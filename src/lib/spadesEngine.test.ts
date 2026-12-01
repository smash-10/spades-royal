import { describe, expect, it } from 'vitest';
import type { Room, SeatPlayer } from '../types/spades';
import {
  createRematchSeats,
  DEFAULT_RULES,
  getActiveBidderSeat,
  getBidOrder,
  getVisualSeatMapping,
  scoreRound,
} from './spadesEngine';

function makeSeats(): SeatPlayer[] {
  return [
    { seatIndex: 0, profileId: 'p0', name: 'Alex', avatar: 'spade-gold', joinedAt: '' },
    { seatIndex: 1, profileId: 'p1', name: 'Elena', avatar: 'diamond-ruby', joinedAt: '' },
    { seatIndex: 2, profileId: 'p2', name: 'Marcus', avatar: 'crown-royal', joinedAt: '' },
    { seatIndex: 3, profileId: 'p3', name: 'Devon', avatar: 'club-emerald', joinedAt: '' },
  ];
}

function makeRoom(overrides: Partial<Room> = {}): Room {
  return {
    id: 'room-1',
    code: 'TEST',
    session_id: 'sess-1',
    host_profile_id: 'p0',
    mode: 'partners',
    rules: { ...DEFAULT_RULES },
    status: 'tricks',
    dealer_seat: 0,
    current_round: 1,
    seats: makeSeats(),
    current_bids: {},
    current_tricks: {},
    rounds: [],
    team_names: { A: 'Alex & Marcus', B: 'Elena & Devon' },
    winner: null,
    rematch_room_code: null,
    created_at: '',
    updated_at: '',
    ...overrides,
  };
}

describe('spadesEngine', () => {
  it('computes clockwise bid order starting left of dealer', () => {
    expect(getBidOrder(0)).toEqual([1, 2, 3, 0]);
    expect(getBidOrder(2)).toEqual([3, 0, 1, 2]);
    expect(
      getActiveBidderSeat(0, {
        1: { bid: 3, placedAt: '' },
        2: { bid: 4, placedAt: '' },
      })
    ).toBe(3);
  });

  it('rotates visual seats so viewer is always at bottom and partner at top', () => {
    expect(getVisualSeatMapping(0)).toEqual({ bottom: 0, left: 1, top: 2, right: 3 });
    expect(getVisualSeatMapping(1)).toEqual({ bottom: 1, left: 2, top: 3, right: 0 });
    expect(getVisualSeatMapping(2)).toEqual({ bottom: 2, left: 3, top: 0, right: 1 });
    expect(getVisualSeatMapping(3)).toEqual({ bottom: 3, left: 0, top: 1, right: 2 });
  });

  it('scores standard 2v2 round with bags and set accurately', () => {
    const room = makeRoom({
      current_bids: {
        0: { bid: 3, placedAt: '' },
        2: { bid: 3, placedAt: '' }, // Team A bid 6
        1: { bid: 4, placedAt: '' },
        3: { bid: 3, placedAt: '' }, // Team B bid 7
      },
      current_tricks: { 0: 4, 2: 4, 1: 3, 3: 2 }, // Team A = 8 (+60 + 2 bags = +62), Team B = 5 (Set -70)
    });

    const { roundRecord, winner } = scoreRound(room);
    expect(roundRecord.scoreDeltas.A).toBe(62);
    expect(roundRecord.cumulativeBags.A).toBe(2);
    expect(roundRecord.scoreDeltas.B).toBe(-70);
    expect(roundRecord.cumulativeBags.B).toBe(0);
    expect(roundRecord.events.some((e) => e.type === 'set' && e.team === 'B')).toBe(true);
    expect(winner).toBeNull();
  });

  it('scores Nil Made and Blind Nil Set properly alongside partner bid', () => {
    const room = makeRoom({
      current_bids: {
        0: { bid: 0, blindNil: false, placedAt: '' }, // Alex Nil
        2: { bid: 6, placedAt: '' }, // Marcus 6
        1: { bid: 0, blindNil: true, placedAt: '' }, // Elena Blind Nil
        3: { bid: 5, placedAt: '' }, // Devon 5
      },
      current_tricks: { 0: 0, 2: 7, 1: 1, 3: 5 },
      // Team A: Nil made (+100) + partner 6 made (+60) + 1 bag (+1) = +161
      // Team B: Blind Nil set (-200) + partner 5 made (+50) + 1 failed-nil bag (+1) = -149
    });

    const { roundRecord } = scoreRound(room);
    expect(roundRecord.scoreDeltas.A).toBe(161);
    expect(roundRecord.cumulativeBags.A).toBe(1);
    expect(roundRecord.scoreDeltas.B).toBe(-149);
    expect(roundRecord.cumulativeBags.B).toBe(1);
    expect(roundRecord.events.some((e) => e.type === 'nil_made')).toBe(true);
    expect(roundRecord.events.some((e) => e.type === 'blind_nil_set')).toBe(true);
  });

  it('triggers -100 sandbag penalty when reaching 10 cumulative bags', () => {
    const prevRound = scoreRound(
      makeRoom({
        current_bids: {
          0: { bid: 2, placedAt: '' },
          2: { bid: 2, placedAt: '' },
          1: { bid: 1, placedAt: '' },
          3: { bid: 1, placedAt: '' },
        },
        current_tricks: { 0: 6, 2: 5, 1: 1, 3: 1 }, // Team A gets 7 bags
      })
    ).roundRecord;

    const room2 = makeRoom({
      current_round: 2,
      rounds: [prevRound],
      current_bids: {
        0: { bid: 2, placedAt: '' },
        2: { bid: 2, placedAt: '' },
        1: { bid: 3, placedAt: '' },
        3: { bid: 2, placedAt: '' },
      },
      current_tricks: { 0: 4, 2: 4, 1: 3, 3: 2 }, // Team A gets 4 more bags -> 11 bags -> -100, 1 remaining
    });

    const { roundRecord } = scoreRound(room2);
    expect(roundRecord.scoreDeltas.A).toBe(40 + 4 - 100);
    expect(roundRecord.cumulativeBags.A).toBe(1);
    expect(roundRecord.events.some((e) => e.type === 'bagged' && e.team === 'A')).toBe(true);
  });

  it('supports 10-for-200 house rule', () => {
    const room = makeRoom({
      rules: { ...DEFAULT_RULES, tenForTwoHundred: true },
      current_bids: {
        0: { bid: 5, placedAt: '' },
        2: { bid: 5, placedAt: '' },
        1: { bid: 1, placedAt: '' },
        3: { bid: 1, placedAt: '' },
      },
      current_tricks: { 0: 5, 2: 6, 1: 1, 3: 1 },
    });

    const { roundRecord } = scoreRound(room);
    expect(roundRecord.scoreDeltas.A).toBe(201);
    expect(roundRecord.events.some((e) => e.type === 'ten_for_200')).toBe(true);
  });

  it('scores Cutthroat 4-player mode and declares winner when target reached without tie', () => {
    const room = makeRoom({
      mode: 'cutthroat',
      rules: { ...DEFAULT_RULES, targetScore: 250 },
      current_bids: {
        0: { bid: 0, blindNil: true, placedAt: '' }, // +200
        1: { bid: 5, placedAt: '' }, // +50
        2: { bid: 5, placedAt: '' }, // +50
        3: { bid: 3, placedAt: '' }, // +30
      },
      current_tricks: { 0: 0, 1: 5, 2: 5, 3: 3 },
    });

    const round1 = scoreRound(room);
    expect(round1.roundRecord.cumulativeScores['0']).toBe(200);
    expect(round1.winner).toBeNull();

    const room2 = makeRoom({
      mode: 'cutthroat',
      rules: { ...DEFAULT_RULES, targetScore: 250 },
      current_round: 2,
      rounds: [round1.roundRecord],
      current_bids: {
        0: { bid: 5, placedAt: '' }, // +50 -> 250
        1: { bid: 3, placedAt: '' },
        2: { bid: 3, placedAt: '' },
        3: { bid: 2, placedAt: '' },
      },
      current_tricks: { 0: 5, 1: 3, 2: 3, 3: 2 },
    });

    const round2 = scoreRound(room2);
    expect(round2.winner?.key).toBe('0');
    expect(round2.winner?.label).toBe('Alex');
  });

  it('swaps partners cleanly on rematch', () => {
    const seats = makeSeats();
    const swapped = createRematchSeats(seats, true);
    expect(swapped.map((s) => s?.name)).toEqual(['Alex', 'Marcus', 'Elena', 'Devon']);
  });
});
