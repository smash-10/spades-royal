import type {
  BidEntry,
  GameMode,
  Room,
  RoomRules,
  RoundBreakdownItem,
  RoundEvent,
  RoundRecord,
  ScoreMap,
  SeatIndex,
  SeatPlayer,
  TeamKey,
  WinnerInfo,
} from '../types/spades';

export const DEFAULT_RULES: RoomRules = {
  targetScore: 500,
  bagPenaltyThreshold: 10,
  bagPenaltyPoints: -100,
  nilPoints: 100,
  blindNilPoints: 200,
  allowBlindNil: true,
  blindNilOnlyWhenDown: false,
  tenForTwoHundred: false,
  minTeamBid: 0,
};

export const SEAT_LABELS: Record<SeatIndex, string> = {
  0: 'South',
  1: 'West',
  2: 'North',
  3: 'East',
};

export function getTeamForSeat(seatIndex: SeatIndex): TeamKey {
  return seatIndex === 0 || seatIndex === 2 ? 'A' : 'B';
}

export function getPartnerSeat(seatIndex: SeatIndex): SeatIndex {
  return ((seatIndex + 2) % 4) as SeatIndex;
}

/**
 * Clockwise bidding order starting left of the dealer.
 * Around the table: 0 (Bottom/South) -> 1 (Left/West) -> 2 (Top/North) -> 3 (Right/East) -> 0.
 */
export function getBidOrder(dealerSeat: SeatIndex): SeatIndex[] {
  return [
    ((dealerSeat + 1) % 4) as SeatIndex,
    ((dealerSeat + 2) % 4) as SeatIndex,
    ((dealerSeat + 3) % 4) as SeatIndex,
    dealerSeat,
  ];
}

export function getActiveBidderSeat(
  dealerSeat: SeatIndex,
  currentBids: Record<number, BidEntry>
): SeatIndex | null {
  const order = getBidOrder(dealerSeat);
  for (const seat of order) {
    if (!currentBids[seat]) {
      return seat;
    }
  }
  return null;
}

export function getLastPlacedBidSeat(
  dealerSeat: SeatIndex,
  currentBids: Record<number, BidEntry>
): SeatIndex | null {
  const order = getBidOrder(dealerSeat);
  let last: SeatIndex | null = null;
  for (const seat of order) {
    if (currentBids[seat]) {
      last = seat;
    }
  }
  return last;
}

/**
 * Returns the 4 seat indices mapped to screen positions { bottom, left, top, right }
 * so the viewing player always sits at the bottom and their partner sits across top.
 */
export function getVisualSeatMapping(viewerSeat: SeatIndex | null): {
  bottom: SeatIndex;
  left: SeatIndex;
  top: SeatIndex;
  right: SeatIndex;
} {
  const base = viewerSeat ?? 0;
  return {
    bottom: base,
    left: ((base + 1) % 4) as SeatIndex,
    top: ((base + 2) % 4) as SeatIndex,
    right: ((base + 3) % 4) as SeatIndex,
  };
}

export function getLatestScores(mode: GameMode, rounds: RoundRecord[]): ScoreMap {
  if (rounds.length > 0) {
    return { ...rounds[rounds.length - 1].cumulativeScores };
  }
  return mode === 'partners' ? { A: 0, B: 0 } : { '0': 0, '1': 0, '2': 0, '3': 0 };
}

export function getLatestBags(mode: GameMode, rounds: RoundRecord[]): ScoreMap {
  if (rounds.length > 0) {
    return { ...rounds[rounds.length - 1].cumulativeBags };
  }
  return mode === 'partners' ? { A: 0, B: 0 } : { '0': 0, '1': 0, '2': 0, '3': 0 };
}

export function canBidBlindNil(room: Room, seatIndex: SeatIndex): boolean {
  if (!room.rules.allowBlindNil) return false;
  if (!room.rules.blindNilOnlyWhenDown) return true;
  const scores = getLatestScores(room.mode, room.rounds);
  if (room.mode === 'partners') {
    const myTeam = getTeamForSeat(seatIndex);
    const otherTeam: TeamKey = myTeam === 'A' ? 'B' : 'A';
    return (scores[otherTeam] ?? 0) - (scores[myTeam] ?? 0) >= 100;
  }
  const myScore = scores[String(seatIndex)] ?? 0;
  const maxOther = Math.max(
    ...[0, 1, 2, 3].filter((s) => s !== seatIndex).map((s) => scores[String(s)] ?? 0)
  );
  return maxOther - myScore >= 100;
}

export function getMinAllowedBidForSeat(room: Room, seatIndex: SeatIndex): number {
  if (room.mode !== 'partners' || room.rules.minTeamBid <= 0) return 1;
  const partnerSeat = getPartnerSeat(seatIndex);
  const partnerBid = room.current_bids[partnerSeat];
  if (!partnerBid) return 1;
  // If partner bid Nil, min team bid applies to the non-nil partner (or allow normal floor)
  if (partnerBid.bid === 0) return 1;
  const needed = room.rules.minTeamBid - partnerBid.bid;
  return Math.max(1, Math.min(13, needed));
}

export function getTotalTricksEntered(tricks: Record<number, number>): {
  countEntered: number;
  sum: number;
  isValid: boolean;
} {
  let countEntered = 0;
  let sum = 0;
  for (let s = 0; s < 4; s++) {
    if (typeof tricks[s] === 'number' && Number.isFinite(tricks[s])) {
      countEntered++;
      sum += tricks[s];
    }
  }
  return {
    countEntered,
    sum,
    isValid: countEntered === 4 && sum === 13,
  };
}

export function getTotalBids(bids: Record<number, BidEntry>): number {
  let sum = 0;
  for (let s = 0; s < 4; s++) {
    if (bids[s]) sum += bids[s].bid;
  }
  return sum;
}

export function formatBidLabel(entry: BidEntry | undefined): string {
  if (!entry) return '—';
  if (entry.bid === 0) return entry.blindNil ? 'Blind Nil' : 'Nil';
  return String(entry.bid);
}

export function scoreRound(room: Room): {
  roundRecord: RoundRecord;
  winner: WinnerInfo | null;
} {
  const { mode, rules, seats, current_bids: bids, current_tricks: tricks } = room;
  const prevScores = getLatestScores(mode, room.rounds);
  const prevBags = getLatestBags(mode, room.rounds);

  const scoreDeltas: ScoreMap = {};
  const cumulativeScores: ScoreMap = {};
  const bagsDeltas: ScoreMap = {};
  const cumulativeBags: ScoreMap = {};
  const breakdown: Record<string, RoundBreakdownItem> = {};
  const events: RoundEvent[] = [];

  if (mode === 'partners') {
    const teams: { key: TeamKey; seatIndices: [SeatIndex, SeatIndex]; label: string }[] = [
      { key: 'A', seatIndices: [0, 2], label: room.team_names.A },
      { key: 'B', seatIndices: [1, 3], label: room.team_names.B },
    ];

    for (const team of teams) {
      let nilDelta = 0;
      let nonNilBid = 0;
      let nonNilTricks = 0;
      let failedNilTricks = 0;
      let totalTeamTricks = 0;
      const bidParts: string[] = [];

      for (const s of team.seatIndices) {
        const player = seats[s];
        const playerName = player?.name ?? SEAT_LABELS[s];
        const bidEntry = bids[s] ?? { bid: 1, placedAt: '' };
        const t = tricks[s] ?? 0;
        totalTeamTricks += t;

        if (bidEntry.bid === 0) {
          const isBlind = Boolean(bidEntry.blindNil);
          const pts = isBlind ? rules.blindNilPoints : rules.nilPoints;
          bidParts.push(isBlind ? 'BN' : 'Nil');
          if (t === 0) {
            nilDelta += pts;
            events.push({
              type: isBlind ? 'blind_nil_made' : 'nil_made',
              actorLabel: playerName,
              team: team.key,
              seatIndex: s,
              pointsDelta: pts,
            });
          } else {
            nilDelta -= pts;
            failedNilTricks += t;
            events.push({
              type: isBlind ? 'blind_nil_set' : 'nil_set',
              actorLabel: playerName,
              team: team.key,
              seatIndex: s,
              pointsDelta: -pts,
            });
          }
        } else {
          nonNilBid += bidEntry.bid;
          nonNilTricks += t;
          bidParts.push(String(bidEntry.bid));
        }
      }

      let baseDelta = 0;
      let roundBags = 0;

      if (nonNilBid > 0) {
        const isTenFor200 = rules.tenForTwoHundred && nonNilBid >= 10;
        const contractPoints = isTenFor200 ? 200 : nonNilBid * 10;

        if (nonNilTricks >= nonNilBid) {
          baseDelta = contractPoints;
          roundBags = nonNilTricks - nonNilBid + failedNilTricks;
          if (isTenFor200) {
            events.push({
              type: 'ten_for_200',
              actorLabel: team.label,
              team: team.key,
              pointsDelta: 200,
            });
          }
        } else {
          baseDelta = -contractPoints;
          // Failed nil tricks still count as bags if any occurred alongside a set partner
          roundBags = failedNilTricks;
          events.push({
            type: 'set',
            actorLabel: team.label,
            team: team.key,
            pointsDelta: -contractPoints,
          });
        }
      } else {
        // Both partners bid Nil — any tricks taken become bags
        roundBags = failedNilTricks;
      }

      const bagDelta = roundBags;
      let nextBags = (prevBags[team.key] ?? 0) + roundBags;
      let bagPenaltyDelta = 0;

      if (rules.bagPenaltyThreshold > 0 && nextBags >= rules.bagPenaltyThreshold) {
        const penalties = Math.floor(nextBags / rules.bagPenaltyThreshold);
        bagPenaltyDelta = penalties * rules.bagPenaltyPoints;
        nextBags = nextBags % rules.bagPenaltyThreshold;
        events.push({
          type: 'bagged',
          actorLabel: team.label,
          team: team.key,
          pointsDelta: bagPenaltyDelta,
        });
      }

      const totalDelta = baseDelta + nilDelta + bagDelta + bagPenaltyDelta;
      const nextScore = (prevScores[team.key] ?? 0) + totalDelta;

      scoreDeltas[team.key] = totalDelta;
      cumulativeScores[team.key] = nextScore;
      bagsDeltas[team.key] = roundBags;
      cumulativeBags[team.key] = nextBags;

      breakdown[team.key] = {
        label: team.label,
        bidSummary: nonNilBid > 0 ? `${nonNilBid} (${bidParts.join(' + ')})` : bidParts.join(' + '),
        tricksWon: totalTeamTricks,
        baseDelta,
        nilDelta,
        bagDelta,
        bagPenaltyDelta,
        totalDelta,
        newScore: nextScore,
        newBags: nextBags,
      };
    }
  } else {
    // 4-player Cutthroat mode
    for (let i = 0; i < 4; i++) {
      const s = i as SeatIndex;
      const key = String(s);
      const player = seats[s];
      const playerName = player?.name ?? SEAT_LABELS[s];
      const bidEntry = bids[s] ?? { bid: 1, placedAt: '' };
      const t = tricks[s] ?? 0;

      let baseDelta = 0;
      let nilDelta = 0;
      let roundBags = 0;

      if (bidEntry.bid === 0) {
        const isBlind = Boolean(bidEntry.blindNil);
        const pts = isBlind ? rules.blindNilPoints : rules.nilPoints;
        if (t === 0) {
          nilDelta = pts;
          events.push({
            type: isBlind ? 'blind_nil_made' : 'nil_made',
            actorLabel: playerName,
            seatIndex: s,
            pointsDelta: pts,
          });
        } else {
          nilDelta = -pts;
          roundBags = t;
          events.push({
            type: isBlind ? 'blind_nil_set' : 'nil_set',
            actorLabel: playerName,
            seatIndex: s,
            pointsDelta: -pts,
          });
        }
      } else {
        const isTenFor200 = rules.tenForTwoHundred && bidEntry.bid >= 10;
        const contractPoints = isTenFor200 ? 200 : bidEntry.bid * 10;
        if (t >= bidEntry.bid) {
          baseDelta = contractPoints;
          roundBags = t - bidEntry.bid;
          if (isTenFor200) {
            events.push({
              type: 'ten_for_200',
              actorLabel: playerName,
              seatIndex: s,
              pointsDelta: 200,
            });
          }
        } else {
          baseDelta = -contractPoints;
          events.push({
            type: 'set',
            actorLabel: playerName,
            seatIndex: s,
            pointsDelta: -contractPoints,
          });
        }
      }

      const bagDelta = roundBags;
      let nextBags = (prevBags[key] ?? 0) + roundBags;
      let bagPenaltyDelta = 0;

      if (rules.bagPenaltyThreshold > 0 && nextBags >= rules.bagPenaltyThreshold) {
        const penalties = Math.floor(nextBags / rules.bagPenaltyThreshold);
        bagPenaltyDelta = penalties * rules.bagPenaltyPoints;
        nextBags = nextBags % rules.bagPenaltyThreshold;
        events.push({
          type: 'bagged',
          actorLabel: playerName,
          seatIndex: s,
          pointsDelta: bagPenaltyDelta,
        });
      }

      const totalDelta = baseDelta + nilDelta + bagDelta + bagPenaltyDelta;
      const nextScore = (prevScores[key] ?? 0) + totalDelta;

      scoreDeltas[key] = totalDelta;
      cumulativeScores[key] = nextScore;
      bagsDeltas[key] = roundBags;
      cumulativeBags[key] = nextBags;

      breakdown[key] = {
        label: playerName,
        bidSummary: formatBidLabel(bidEntry),
        tricksWon: t,
        baseDelta,
        nilDelta,
        bagDelta,
        bagPenaltyDelta,
        totalDelta,
        newScore: nextScore,
        newBags: nextBags,
      };
    }
  }

  const roundRecord: RoundRecord = {
    roundNumber: room.current_round,
    dealerSeat: room.dealer_seat,
    bids: { ...bids },
    tricks: { ...tricks },
    scoreDeltas,
    cumulativeScores,
    bagsDeltas,
    cumulativeBags,
    breakdown,
    events,
    completedAt: new Date().toISOString(),
  };

  const winner = evaluateWinner(room, cumulativeScores);

  return { roundRecord, winner };
}

export function evaluateWinner(room: Room, cumulativeScores: ScoreMap): WinnerInfo | null {
  const target = room.rules.targetScore;
  const entries = Object.entries(cumulativeScores).sort((a, b) => b[1] - a[1]);
  if (entries.length < 2) return null;

  const [topKey, topScore] = entries[0];
  const [, secondScore] = entries[1];

  // Must reach targetScore AND break ties (if tied at top, play overtime hand!)
  if (topScore < target || topScore === secondScore) {
    return null;
  }

  if (room.mode === 'partners') {
    const teamKey = topKey as TeamKey;
    const seatIndices: SeatIndex[] = teamKey === 'A' ? [0, 2] : [1, 3];
    const winnerProfileIds = seatIndices
      .map((s) => room.seats[s]?.profileId)
      .filter((id): id is string => Boolean(id));
    return {
      type: 'team',
      key: teamKey,
      label: room.team_names[teamKey],
      winnerProfileIds,
      finalScores: { ...cumulativeScores },
    };
  }

  const seatIdx = Number(topKey) as SeatIndex;
  const player = room.seats[seatIdx];
  return {
    type: 'player',
    key: topKey,
    label: player?.name ?? SEAT_LABELS[seatIdx],
    winnerProfileIds: player ? [player.profileId] : [],
    finalScores: { ...cumulativeScores },
  };
}

export function evaluateEarlyWinner(room: Room, cumulativeScores: ScoreMap): WinnerInfo {
  const entries = Object.entries(cumulativeScores).sort((a, b) => b[1] - a[1]);
  const [topKey, topScore] = entries[0] ?? ['A', 0];
  const [, secondScore] = entries[1] ?? ['B', 0];

  if (topScore === secondScore) {
    return {
      type: room.mode === 'partners' ? 'team' : 'player',
      key: 'TIE',
      label: 'Tie Game',
      winnerProfileIds: [],
      finalScores: { ...cumulativeScores },
    };
  }

  if (room.mode === 'partners') {
    const teamKey = topKey as TeamKey;
    const seatIndices: SeatIndex[] = teamKey === 'A' ? [0, 2] : [1, 3];
    const winnerProfileIds = seatIndices
      .map((s) => room.seats[s]?.profileId)
      .filter((id): id is string => Boolean(id));
    return {
      type: 'team',
      key: teamKey,
      label: room.team_names[teamKey],
      winnerProfileIds,
      finalScores: { ...cumulativeScores },
    };
  }

  const seatIdx = Number(topKey) as SeatIndex;
  const player = room.seats[seatIdx];
  return {
    type: 'player',
    key: topKey,
    label: player?.name ?? SEAT_LABELS[seatIdx],
    winnerProfileIds: player ? [player.profileId] : [],
    finalScores: { ...cumulativeScores },
  };
}

export function deriveTeamNames(seats: (SeatPlayer | null)[]): { A: string; B: string } {
  const s0 = seats[0]?.name;
  const s2 = seats[2]?.name;
  const s1 = seats[1]?.name;
  const s3 = seats[3]?.name;

  const teamA = s0 && s2 ? `${s0} & ${s2}` : s0 || s2 ? `${s0 ?? s2}'s Team` : 'Gold Team (N/S)';
  const teamB = s1 && s3 ? `${s1} & ${s3}` : s1 || s3 ? `${s1 ?? s3}'s Team` : 'Ivory Team (E/W)';

  return { A: teamA, B: teamB };
}

export function createRematchSeats(
  seats: (SeatPlayer | null)[],
  swapPartners: boolean
): (SeatPlayer | null)[] {
  const now = new Date().toISOString();
  if (!swapPartners) {
    return seats.map((seat, idx) =>
      seat ? { ...seat, seatIndex: idx as SeatIndex, joinedAt: now } : null
    );
  }
  // Rotate seats 1 and 2 so original Team A (0,2) splits: new Team A is (0,1), new Team B is (2,3)
  const reordered = [seats[0], seats[2], seats[1], seats[3]];
  return reordered.map((seat, idx) =>
    seat ? { ...seat, seatIndex: idx as SeatIndex, joinedAt: now } : null
  );
}
