import { describe, expect, it } from 'vitest';
import type { Card, PlayedCard, Room } from '../types/spades';
import { DEFAULT_RULES } from './spadesEngine';
import {
  chooseBotBid,
  chooseBotCard,
  createFullDeck,
  dealVirtualState,
  determineTrickWinner,
  getLegalCards,
} from './virtualDeck';

const card = (id: string, suit: Card['suit'], rank: Card['rank']): Card => ({ id, suit, rank });

describe('virtualDeck', () => {
  it('deals 52 unique cards evenly (13 per seat)', () => {
    expect(createFullDeck()).toHaveLength(52);
    const vs = dealVirtualState(0);
    const allIds = new Set<string>();
    for (let s = 0; s < 4; s++) {
      expect(vs.hands[s]).toHaveLength(13);
      vs.hands[s].forEach((c) => allIds.add(c.id));
    }
    expect(allIds.size).toBe(52);
    expect(vs.leadSeat).toBe(1);
    expect(vs.turnSeat).toBe(1);
  });

  it('prevents leading spades before spades are broken unless holding only spades', () => {
    const mixedHand = [card('AS', 'spades', 14), card('5H', 'hearts', 5), card('9C', 'clubs', 9)];
    expect(getLegalCards(mixedHand, [], false).map((c) => c.id)).toEqual(['5H', '9C']);
    expect(getLegalCards(mixedHand, [], true)).toHaveLength(3);

    const onlySpades = [card('2S', 'spades', 2), card('KS', 'spades', 13)];
    expect(getLegalCards(onlySpades, [], false)).toHaveLength(2);
  });

  it('enforces following led suit when able, allows trump/slough when void', () => {
    const trick: PlayedCard[] = [{ seatIndex: 0, card: card('QH', 'hearts', 12) }];
    const hasHeart = [card('3H', 'hearts', 3), card('AS', 'spades', 14), card('KC', 'clubs', 13)];
    expect(getLegalCards(hasHeart, trick, false).map((c) => c.id)).toEqual(['3H']);

    const voidHeart = [card('2S', 'spades', 2), card('KC', 'clubs', 13)];
    expect(getLegalCards(voidHeart, trick, false)).toHaveLength(2);
  });

  it('determines trick winner properly with led suit and spade trump', () => {
    const noTrump: PlayedCard[] = [
      { seatIndex: 1, card: card('10D', 'diamonds', 10) },
      { seatIndex: 2, card: card('AD', 'diamonds', 14) },
      { seatIndex: 3, card: card('KH', 'hearts', 13) },
      { seatIndex: 0, card: card('JD', 'diamonds', 11) },
    ];
    expect(determineTrickWinner(noTrump)).toBe(2);

    const trumped: PlayedCard[] = [
      { seatIndex: 1, card: card('AD', 'diamonds', 14) },
      { seatIndex: 2, card: card('2S', 'spades', 2) },
      { seatIndex: 3, card: card('7S', 'spades', 7) },
      { seatIndex: 0, card: card('KD', 'diamonds', 13) },
    ];
    expect(determineTrickWinner(trumped)).toBe(3);
  });

  it('bot always plays a legal card and saves a Nil partner when possible', () => {
    const vs = dealVirtualState(0);
    const room: Room = {
      id: 'r1',
      code: 'VIRT',
      session_id: 's1',
      host_profile_id: 'p0',
      mode: 'partners',
      rules: { ...DEFAULT_RULES, tableType: 'virtual' },
      status: 'playing',
      dealer_seat: 0,
      current_round: 1,
      seats: [null, null, null, null],
      current_bids: {
        0: { bid: 0, placedAt: '' }, // Nil partner!
        1: { bid: 4, placedAt: '' },
        2: { bid: 5, placedAt: '' },
        3: { bid: 4, placedAt: '' },
      },
      current_tricks: { 0: 0, 1: 0, 2: 0, 3: 0 },
      rounds: [],
      team_names: { A: 'A', B: 'B' },
      virtual_state: vs,
      winner: null,
      rematch_room_code: null,
      created_at: '',
      updated_at: '',
    };

    const bid = chooseBotBid(vs.hands[1], room, 1);
    expect(bid.bid).toBeGreaterThanOrEqual(0);
    expect(bid.bid).toBeLessThanOrEqual(11);

    // Seat 0 (Nil) is currently accidentally winning with 9H -> Partner Seat 2 should overtake with AH!
    const hand2 = [card('3H', 'hearts', 3), card('AH', 'hearts', 14)];
    const stateWithNilWinning = {
      ...vs,
      currentTrick: [
        { seatIndex: 0 as const, card: card('9H', 'hearts', 9) },
        { seatIndex: 1 as const, card: card('4H', 'hearts', 4) },
      ],
    };
    const chosen = chooseBotCard(hand2, stateWithNilWinning, room, 2);
    expect(chosen.id).toBe('AH');
  });
});
