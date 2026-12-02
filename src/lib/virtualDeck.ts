import type {
  Card,
  PlayedCard,
  Rank,
  Room,
  SeatIndex,
  Suit,
  VirtualState,
} from '../types/spades';
import { getMinAllowedBidForSeat, getPartnerSeat } from './spadesEngine';

export const SUIT_ORDER: Record<Suit, number> = {
  diamonds: 0,
  clubs: 1,
  hearts: 2,
  spades: 3,
};

export const SUIT_SYMBOL: Record<Suit, string> = {
  diamonds: '♦',
  clubs: '♣',
  hearts: '♥',
  spades: '♠',
};

export const SUIT_CODE: Record<Suit, string> = {
  diamonds: 'D',
  clubs: 'C',
  hearts: 'H',
  spades: 'S',
};

export function formatRank(rank: Rank): string {
  if (rank === 14) return 'A';
  if (rank === 13) return 'K';
  if (rank === 12) return 'Q';
  if (rank === 11) return 'J';
  return String(rank);
}

export function isRedSuit(suit: Suit): boolean {
  return suit === 'diamonds' || suit === 'hearts';
}

export function createFullDeck(): Card[] {
  const suits: Suit[] = ['diamonds', 'clubs', 'hearts', 'spades'];
  const ranks: Rank[] = [2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14];
  const deck: Card[] = [];
  for (const suit of suits) {
    for (const rank of ranks) {
      deck.push({
        id: `${formatRank(rank)}${SUIT_CODE[suit]}`,
        suit,
        rank,
      });
    }
  }
  return deck;
}

export function shuffleDeck(cards: Card[]): Card[] {
  const copy = [...cards];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

export function sortHand(cards: Card[]): Card[] {
  return [...cards].sort((a, b) => {
    const suitDiff = SUIT_ORDER[a.suit] - SUIT_ORDER[b.suit];
    if (suitDiff !== 0) return suitDiff;
    return a.rank - b.rank;
  });
}

export function dealVirtualState(dealerSeat: SeatIndex): VirtualState {
  const deck = shuffleDeck(createFullDeck());
  const hands: Record<number, Card[]> = {
    0: sortHand(deck.slice(0, 13)),
    1: sortHand(deck.slice(13, 26)),
    2: sortHand(deck.slice(26, 39)),
    3: sortHand(deck.slice(39, 52)),
  };
  const firstLead = ((dealerSeat + 1) % 4) as SeatIndex;
  return {
    hands,
    trickNumber: 1,
    leadSeat: firstLead,
    turnSeat: firstLead,
    spadesBroken: false,
    spadesJustBroken: false,
    currentTrick: [],
    trickComplete: false,
    trickWinnerSeat: null,
    lastTrick: null,
    revealedSeats: {},
  };
}

export function getLegalCards(
  hand: Card[],
  currentTrick: PlayedCard[],
  spadesBroken: boolean
): Card[] {
  if (hand.length === 0) return [];

  // Leading a trick
  if (currentTrick.length === 0) {
    if (spadesBroken) return hand;
    const nonSpades = hand.filter((c) => c.suit !== 'spades');
    return nonSpades.length > 0 ? nonSpades : hand;
  }

  // Following suit
  const ledSuit = currentTrick[0].card.suit;
  const matching = hand.filter((c) => c.suit === ledSuit);
  return matching.length > 0 ? matching : hand;
}

export function cardBeats(challenger: Card, incumbent: Card, ledSuit: Suit): boolean {
  if (challenger.suit === incumbent.suit) {
    return challenger.rank > incumbent.rank;
  }
  if (challenger.suit === 'spades' && incumbent.suit !== 'spades') {
    return true;
  }
  if (incumbent.suit === 'spades') {
    return false;
  }
  if (challenger.suit === ledSuit && incumbent.suit !== ledSuit) {
    return true;
  }
  return false;
}

export function determineTrickWinner(trick: PlayedCard[]): SeatIndex {
  if (trick.length === 0) return 0;
  const ledSuit = trick[0].card.suit;
  let winning = trick[0];
  for (let i = 1; i < trick.length; i++) {
    if (cardBeats(trick[i].card, winning.card, ledSuit)) {
      winning = trick[i];
    }
  }
  return winning.seatIndex;
}

// ==========================================
// Smart Spades Bot AI
// ==========================================

export function chooseBotBid(hand: Card[], room: Room, seatIndex: SeatIndex): {
  bid: number;
  blindNil: boolean;
} {
  const spades = hand.filter((c) => c.suit === 'spades');
  const nonSpades = hand.filter((c) => c.suit !== 'spades');

  // Check if hand is a solid Nil candidate
  const hasSpadeAceOrKing = spades.some((c) => c.rank >= 13);
  const highOffSuit = nonSpades.filter((c) => c.rank >= 13).length;
  if (!hasSpadeAceOrKing && spades.length <= 2 && highOffSuit === 0) {
    const highestSpade = spades.reduce((m, c) => Math.max(m, c.rank), 0);
    if (highestSpade <= 10) {
      return { bid: 0, blindNil: false };
    }
  }

  let expected = 0;

  // Evaluate Spades strength
  if (spades.some((c) => c.rank === 14)) expected += 1.0;
  if (spades.some((c) => c.rank === 13) && spades.length >= 2) expected += 0.85;
  if (spades.some((c) => c.rank === 12) && spades.length >= 3) expected += 0.6;
  if (spades.length >= 4) expected += (spades.length - 3) * 0.72;

  // Evaluate off-suit winners
  for (const suit of ['diamonds', 'clubs', 'hearts'] as const) {
    const suitCards = nonSpades.filter((c) => c.suit === suit);
    if (suitCards.some((c) => c.rank === 14)) expected += 0.92;
    if (suitCards.some((c) => c.rank === 13) && suitCards.length >= 2) expected += 0.55;
    if (suitCards.length === 0 && spades.length >= 2) expected += 0.45; // void trump bonus
  }

  const minFloor = getMinAllowedBidForSeat(room, seatIndex);
  const clamped = Math.max(minFloor, Math.min(11, Math.max(1, Math.round(expected))));
  return { bid: clamped, blindNil: false };
}

export function chooseBotCard(
  hand: Card[],
  virtualState: VirtualState,
  room: Room,
  seatIndex: SeatIndex
): Card {
  const legal = getLegalCards(hand, virtualState.currentTrick, virtualState.spadesBroken);
  if (legal.length <= 1) return legal[0];

  const myBid = room.current_bids[seatIndex]?.bid ?? 1;
  const tryingNil = myBid === 0;
  const trick = virtualState.currentTrick;

  // Sort legal cards ascending by rank (non-spades before spades when mixed)
  const sortedAsc = [...legal].sort((a, b) => {
    const sA = a.suit === 'spades' ? 1 : 0;
    const sB = b.suit === 'spades' ? 1 : 0;
    if (sA !== sB) return sA - sB;
    return a.rank - b.rank;
  });

  // Leading a trick
  if (trick.length === 0) {
    if (tryingNil) {
      return sortedAsc[0]; // Lead lowest safe card
    }
    // Cash off-suit Aces first
    const offAce = legal.find((c) => c.suit !== 'spades' && c.rank === 14);
    if (offAce) return offAce;
    // Cash off-suit Kings if we have at least 2 in that suit
    const offKing = legal.find((c) => c.suit !== 'spades' && c.rank === 13);
    if (offKing) return offKing;
    // Otherwise lead a solid mid/low non-spade card
    return sortedAsc[Math.min(1, sortedAsc.length - 1)];
  }

  const ledSuit = trick[0].card.suit;
  const currentWinnerSeat = determineTrickWinner(trick);
  const currentWinningCard = trick.find((p) => p.seatIndex === currentWinnerSeat)!.card;

  const winningOptions = sortedAsc.filter((c) => cardBeats(c, currentWinningCard, ledSuit));
  const losingOptions = sortedAsc.filter((c) => !cardBeats(c, currentWinningCard, ledSuit));

  if (tryingNil) {
    // Dump highest card that still loses!
    if (losingOptions.length > 0) {
      return losingOptions[losingOptions.length - 1];
    }
    // Forced to win: play lowest winning card
    return winningOptions[0];
  }

  // In 2v2 mode, check if partner is currently winning the trick!
  if (room.mode === 'partners') {
    const partnerSeat = getPartnerSeat(seatIndex);
    const partnerBid = room.current_bids[partnerSeat]?.bid ?? 1;

    // If partner bid Nil and is accidentally winning, SAVE THEM by overtaking!
    if (partnerSeat === currentWinnerSeat && partnerBid === 0 && winningOptions.length > 0) {
      return winningOptions[0];
    }

    // If partner is winning normally with a strong card (or we're 4th seat), duck!
    if (
      partnerSeat === currentWinnerSeat &&
      partnerBid > 0 &&
      (trick.length === 3 ||
        currentWinningCard.rank >= 13 ||
        currentWinningCard.suit === 'spades')
    ) {
      return sortedAsc[0];
    }
  }

  // Try to win with the cheapest winning card
  if (winningOptions.length > 0) {
    return winningOptions[0];
  }

  // Cannot win: slough lowest garbage card
  return sortedAsc[0];
}

export function applyOptimisticCardPlay(
  room: Room,
  seatIndex: SeatIndex,
  cardId: string
): Room | null {
  const vs = room.virtual_state;
  if (!vs || room.status !== 'playing' || vs.trickComplete || vs.turnSeat !== seatIndex) {
    return null;
  }
  const hand = vs.hands[seatIndex] ?? [];
  const chosen = hand.find((c) => c.id === cardId);
  if (!chosen) return null;

  const legal = getLegalCards(hand, vs.currentTrick, vs.spadesBroken);
  if (!legal.some((c) => c.id === chosen.id)) return null;

  const nextHand = hand.filter((c) => c.id !== chosen.id);
  const nextHands = { ...vs.hands, [seatIndex]: nextHand };
  const nextTrick = [...vs.currentTrick, { seatIndex, card: chosen }];
  const justBroke = !vs.spadesBroken && chosen.suit === 'spades';
  const nextBroken = vs.spadesBroken || chosen.suit === 'spades';

  if (nextTrick.length < 4) {
    return {
      ...room,
      virtual_state: {
        ...vs,
        hands: nextHands,
        currentTrick: nextTrick,
        spadesBroken: nextBroken,
        spadesJustBroken: justBroke,
        turnSeat: ((seatIndex + 1) % 4) as SeatIndex,
      },
    };
  }

  const winnerSeat = determineTrickWinner(nextTrick);
  return {
    ...room,
    current_tricks: {
      0: room.current_tricks[0] ?? 0,
      1: room.current_tricks[1] ?? 0,
      2: room.current_tricks[2] ?? 0,
      3: room.current_tricks[3] ?? 0,
      [winnerSeat]: (room.current_tricks[winnerSeat] ?? 0) + 1,
    },
    virtual_state: {
      ...vs,
      hands: nextHands,
      currentTrick: nextTrick,
      spadesBroken: nextBroken,
      spadesJustBroken: justBroke,
      trickComplete: true,
      trickWinnerSeat: winnerSeat,
      turnSeat: winnerSeat,
    },
  };
}
