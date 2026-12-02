import type {
  PartnerChemistry,
  PlayerCareerStats,
  Profile,
  Room,
  SeatIndex,
} from '../types/spades';
import { getPartnerSeat, getTeamForSeat } from './spadesEngine';

export function isBotSeat(
  seat: { isBot?: boolean; profileId: string } | null | undefined
): boolean {
  if (!seat) return false;
  return Boolean(seat.isBot || seat.profileId.startsWith('bot-'));
}

export function roomHasBot(room: Room): boolean {
  return room.seats.some((seat) => isBotSeat(seat));
}

export function isStatsEligibleRoom(room: Room): boolean {
  return room.status === 'finished' && Boolean(room.winner) && !roomHasBot(room);
}

export function computeCareerStats(
  finishedRooms: Room[],
  profiles: Profile[],
  sessionIdFilter?: string
): PlayerCareerStats[] {
  const rooms = finishedRooms
    .filter((r) => isStatsEligibleRoom(r))
    .filter((r) => (!sessionIdFilter ? true : r.session_id === sessionIdFilter))
    .sort((a, b) => new Date(a.updated_at).getTime() - new Date(b.updated_at).getTime());

  const profileMap = new Map<string, Profile>();
  for (const p of profiles) {
    profileMap.set(p.id, p);
  }

  type MutableStats = {
    profileId: string;
    name: string;
    avatar: string;
    gamesPlayed: number;
    wins: number;
    losses: number;
    partnersWins: number;
    partnersGames: number;
    cutthroatWins: number;
    cutthroatGames: number;
    nilAttempts: number;
    nilMade: number;
    blindNilAttempts: number;
    blindNilMade: number;
    timesSet: number;
    totalBags: number;
    bagPenalties: number;
    bidSum: number;
    totalBidsCount: number;
    currentStreak: number;
    partners: Map<string, { id: string; name: string; avatar: string; games: number; wins: number }>;
  };

  const statsMap = new Map<string, MutableStats>();

  const ensurePlayer = (profileId: string, fallbackName: string, fallbackAvatar: string) => {
    let entry = statsMap.get(profileId);
    if (!entry) {
      const prof = profileMap.get(profileId);
      entry = {
        profileId,
        name: prof?.name ?? fallbackName,
        avatar: prof?.avatar ?? fallbackAvatar,
        gamesPlayed: 0,
        wins: 0,
        losses: 0,
        partnersWins: 0,
        partnersGames: 0,
        cutthroatWins: 0,
        cutthroatGames: 0,
        nilAttempts: 0,
        nilMade: 0,
        blindNilAttempts: 0,
        blindNilMade: 0,
        timesSet: 0,
        totalBags: 0,
        bagPenalties: 0,
        bidSum: 0,
        totalBidsCount: 0,
        currentStreak: 0,
        partners: new Map(),
      };
      statsMap.set(profileId, entry);
    }
    return entry;
  };

  for (const room of rooms) {
    const isTie = room.winner?.key === 'TIE';
    const winnerIds = new Set(room.winner?.winnerProfileIds ?? []);

    for (let i = 0; i < 4; i++) {
      const seatIdx = i as SeatIndex;
      const seat = room.seats[seatIdx];
      if (!seat || isBotSeat(seat)) continue;

      const s = ensurePlayer(seat.profileId, seat.name, seat.avatar);
      const didWin = !isTie && winnerIds.has(seat.profileId);

      s.gamesPlayed += 1;
      if (!isTie) {
        if (didWin) {
          s.wins += 1;
          s.currentStreak = s.currentStreak >= 0 ? s.currentStreak + 1 : 1;
        } else {
          s.losses += 1;
          s.currentStreak = s.currentStreak <= 0 ? s.currentStreak - 1 : -1;
        }
      }

      if (room.mode === 'partners') {
        s.partnersGames += 1;
        if (didWin) s.partnersWins += 1;

        const partnerSeat = room.seats[getPartnerSeat(seatIdx)];
        if (partnerSeat && !isBotSeat(partnerSeat)) {
          const pProf = profileMap.get(partnerSeat.profileId);
          const existing = s.partners.get(partnerSeat.profileId) ?? {
            id: partnerSeat.profileId,
            name: pProf?.name ?? partnerSeat.name,
            avatar: pProf?.avatar ?? partnerSeat.avatar,
            games: 0,
            wins: 0,
          };
          existing.games += 1;
          if (didWin) existing.wins += 1;
          s.partners.set(partnerSeat.profileId, existing);
        }
      } else {
        s.cutthroatGames += 1;
        if (didWin) s.cutthroatWins += 1;
      }

      const myTeam = getTeamForSeat(seatIdx);

      // Process round-by-round metrics
      for (const round of room.rounds) {
        const bid = round.bids[seatIdx];
        const tricks = round.tricks[seatIdx] ?? 0;

        if (bid) {
          if (bid.bid === 0) {
            if (bid.blindNil) {
              s.blindNilAttempts += 1;
              if (tricks === 0) s.blindNilMade += 1;
            } else {
              s.nilAttempts += 1;
              if (tricks === 0) s.nilMade += 1;
            }
          } else {
            s.bidSum += bid.bid;
            s.totalBidsCount += 1;
          }
        }

        const key = room.mode === 'partners' ? myTeam : String(seatIdx);
        s.totalBags += round.bagsDeltas[key] ?? 0;

        for (const ev of round.events) {
          if (room.mode === 'partners' && ev.team === myTeam) {
            if (ev.type === 'set') s.timesSet += 1;
            if (ev.type === 'bagged') s.bagPenalties += 1;
          } else if (room.mode === 'cutthroat' && ev.seatIndex === seatIdx) {
            if (ev.type === 'set') s.timesSet += 1;
            if (ev.type === 'bagged') s.bagPenalties += 1;
          }
        }
      }
    }
  }

  const results: PlayerCareerStats[] = [];

  for (const s of statsMap.values()) {
    const partnerRecords: PartnerChemistry[] = Array.from(s.partners.values())
      .map((p) => ({
        partnerId: p.id,
        partnerName: p.name,
        partnerAvatar: p.avatar,
        games: p.games,
        wins: p.wins,
        losses: p.games - p.wins,
        winRate: p.games > 0 ? Math.round((p.wins / p.games) * 100) : 0,
      }))
      .sort((a, b) => b.winRate - a.winRate || b.wins - a.wins);

    results.push({
      profileId: s.profileId,
      name: s.name,
      avatar: s.avatar,
      gamesPlayed: s.gamesPlayed,
      wins: s.wins,
      losses: s.losses,
      winRate: s.gamesPlayed > 0 ? Math.round((s.wins / s.gamesPlayed) * 100) : 0,
      partnersWins: s.partnersWins,
      partnersGames: s.partnersGames,
      cutthroatWins: s.cutthroatWins,
      cutthroatGames: s.cutthroatGames,
      nilAttempts: s.nilAttempts,
      nilMade: s.nilMade,
      blindNilAttempts: s.blindNilAttempts,
      blindNilMade: s.blindNilMade,
      timesSet: s.timesSet,
      totalBags: s.totalBags,
      bagPenalties: s.bagPenalties,
      avgBid: s.totalBidsCount > 0 ? Number((s.bidSum / s.totalBidsCount).toFixed(1)) : 0,
      totalBidsCount: s.totalBidsCount,
      currentStreak: s.currentStreak,
      bestPartner: partnerRecords[0] ?? null,
      partnerRecords,
    });
  }

  return results.sort(
    (a, b) => b.wins - a.wins || b.winRate - a.winRate || b.gamesPlayed - a.gamesPlayed
  );
}
