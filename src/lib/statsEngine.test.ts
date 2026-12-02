import { describe, expect, it } from 'vitest';
import type { Profile, Room, SeatPlayer } from '../types/spades';
import { DEFAULT_RULES } from './spadesEngine';
import { computeCareerStats, isStatsEligibleRoom, roomHasBot } from './statsEngine';

const NOW = '2026-01-01T00:00:00Z';

const PROFILES: Profile[] = [
  { id: 'p1', name: 'Alice', avatar: 'unicorn', pin_hash: null, created_at: NOW },
  { id: 'p2', name: 'Bob', avatar: 'beer', pin_hash: null, created_at: NOW },
  { id: 'p3', name: 'Cara', avatar: 'golf', pin_hash: null, created_at: NOW },
  { id: 'p4', name: 'Dan', avatar: 'shark', pin_hash: null, created_at: NOW },
];

function makeRoom(id: string, seats: [SeatPlayer, SeatPlayer, SeatPlayer, SeatPlayer]): Room {
  return {
    id,
    code: id.toUpperCase(),
    session_id: 'sess-1',
    mode: 'partners',
    status: 'finished',
    host_profile_id: 'p1',
    rules: { ...DEFAULT_RULES },
    team_names: { A: 'Alice & Cara', B: 'Bob & Dan' },
    seats,
    dealer_seat: 0,
    current_round: 3,
    current_bids: {},
    current_tricks: {},
    rematch_room_code: null,
    rounds: [
      {
        roundNumber: 1,
        dealerSeat: 0,
        bids: {
          0: { bid: 3, blindNil: false, placedAt: NOW },
          1: { bid: 3, blindNil: false, placedAt: NOW },
          2: { bid: 3, blindNil: false, placedAt: NOW },
          3: { bid: 4, blindNil: false, placedAt: NOW },
        },
        tricks: { 0: 4, 1: 3, 2: 3, 3: 3 },
        scoreDeltas: { A: 61, B: 70 },
        cumulativeScores: { A: 61, B: 70 },
        bagsDeltas: { A: 1, B: 0 },
        cumulativeBags: { A: 1, B: 0 },
        events: [],
        breakdown: {},
        completedAt: '2026-01-01T00:10:00Z',
      },
    ],
    winner: {
      type: 'team',
      key: 'A',
      label: 'Alice & Cara',
      winnerProfileIds: ['p1', 'p3'],
      finalScores: { A: 260, B: 180 },
    },
    created_at: NOW,
    updated_at: '2026-01-01T00:20:00Z',
  };
}

const HUMAN_SEATS: [SeatPlayer, SeatPlayer, SeatPlayer, SeatPlayer] = [
  { seatIndex: 0, profileId: 'p1', name: 'Alice', avatar: 'unicorn', joinedAt: NOW },
  { seatIndex: 1, profileId: 'p2', name: 'Bob', avatar: 'beer', joinedAt: NOW },
  { seatIndex: 2, profileId: 'p3', name: 'Cara', avatar: 'golf', joinedAt: NOW },
  { seatIndex: 3, profileId: 'p4', name: 'Dan', avatar: 'shark', joinedAt: NOW },
];

describe('statsEngine bot-game exclusion', () => {
  it('excludes entire game from scores & stats when any seat has isBot: true', () => {
    const botRoom = makeRoom('r-bot', [
      HUMAN_SEATS[0],
      HUMAN_SEATS[1],
      HUMAN_SEATS[2],
      { seatIndex: 3, profileId: 'bot-seat-3', name: 'Ace (Bot)', avatar: 'crown', isBot: true, joinedAt: NOW },
    ]);

    expect(roomHasBot(botRoom)).toBe(true);
    expect(isStatsEligibleRoom(botRoom)).toBe(false);
    expect(computeCareerStats([botRoom], PROFILES)).toEqual([]);
  });

  it('excludes entire game when a seat has a bot- prefixed profileId even without isBot flag', () => {
    const legacyBotRoom = makeRoom('r-legacy-bot', [
      HUMAN_SEATS[0],
      { seatIndex: 1, profileId: 'bot-1', name: 'Bot', avatar: 'spade', joinedAt: NOW },
      HUMAN_SEATS[2],
      HUMAN_SEATS[3],
    ]);

    expect(roomHasBot(legacyBotRoom)).toBe(true);
    expect(isStatsEligibleRoom(legacyBotRoom)).toBe(false);
    expect(computeCareerStats([legacyBotRoom], PROFILES)).toEqual([]);
  });

  it('counts all-human finished games normally while ignoring bot games alongside them', () => {
    const humanRoom = makeRoom('r-human', HUMAN_SEATS);
    const botRoom = makeRoom('r-bot-2', [
      HUMAN_SEATS[0],
      { seatIndex: 1, profileId: 'bot-seat-1', name: 'Duke (Bot)', avatar: 'club', isBot: true, joinedAt: NOW },
      HUMAN_SEATS[2],
      HUMAN_SEATS[3],
    ]);

    expect(isStatsEligibleRoom(humanRoom)).toBe(true);
    const stats = computeCareerStats([humanRoom, botRoom], PROFILES);
    expect(stats).toHaveLength(4);

    const alice = stats.find((p) => p.profileId === 'p1');
    expect(alice?.gamesPlayed).toBe(1);
    expect(alice?.wins).toBe(1);
    expect(alice?.totalBags).toBe(1);
    expect(alice?.partnerRecords).toHaveLength(1);
    expect(alice?.partnerRecords[0].partnerId).toBe('p3');
  });
});
