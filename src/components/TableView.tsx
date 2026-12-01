import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  ClipboardList,
  Crown,
  Dices,
  Play,
  QrCode,
  RefreshCw,
  RotateCcw,
  Shuffle,
  Sparkles,
  Trophy,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import {
  playBaggedSound,
  playChipSound,
  playDealChime,
  playNilMade,
  playSetSound,
  playSoftTap,
  playVictoryFanfare,
} from '../lib/sounds';
import {
  canBidBlindNil,
  formatBidLabel,
  getActiveBidderSeat,
  getBidOrder,
  getLatestBags,
  getLatestScores,
  getMinAllowedBidForSeat,
  getTeamForSeat,
  getTotalBids,
  getTotalTricksEntered,
  getVisualSeatMapping,
  SEAT_LABELS,
} from '../lib/spadesEngine';
import { computeCareerStats } from '../lib/statsEngine';
import {
  beginTrickEntry,
  claimSeat,
  createRematch,
  fillSamplePlayers,
  rotateLobbyDealer,
  scoreCurrentRound,
  startGame,
  submitBid,
  submitTricks,
  undoLastBid,
  undoLastRound,
  vacateSeat,
} from '../lib/store';
import { isSupabaseConfigured } from '../lib/supabaseClient';
import type { Profile, Room, RoundEvent, SeatIndex } from '../types/spades';
import { AvatarBadge } from './AvatarBadge';
import { CenterTrickFan, MiniCardFan, PlayingCardNumButton } from './CardProps';
import { CelebrationBurst } from './CelebrationBurst';
import { QrInviteModal } from './QrInviteModal';
import { ScorecardModal } from './ScorecardModal';

interface TableViewProps {
  room: Room;
  allRooms: Room[];
  profiles: Profile[];
  currentProfile: Profile;
  onExitTable: () => void;
  onOpenRoomCode: (code: string) => void;
  onSwitchLocalProfile?: (profileId: string) => void;
}

interface ActiveBanner {
  id: string;
  title: string;
  sub: string;
  pts: string;
  tone: 'positive' | 'negative';
}

function eventToBanner(ev: RoundEvent, idx: number): ActiveBanner {
  const sign = ev.pointsDelta >= 0 ? '+' : '';
  switch (ev.type) {
    case 'blind_nil_made':
      return {
        id: `${ev.type}-${idx}-${Date.now()}`,
        title: 'BLIND NIL MADE!',
        sub: `${ev.actorLabel} pulled off the impossible`,
        pts: `${sign}${ev.pointsDelta}`,
        tone: 'positive',
      };
    case 'nil_made':
      return {
        id: `${ev.type}-${idx}-${Date.now()}`,
        title: 'NIL MADE!',
        sub: `${ev.actorLabel} dodged every single trick`,
        pts: `${sign}${ev.pointsDelta}`,
        tone: 'positive',
      };
    case 'blind_nil_set':
      return {
        id: `${ev.type}-${idx}-${Date.now()}`,
        title: 'BLIND NIL SET!',
        sub: `${ev.actorLabel} got caught taking a trick`,
        pts: `${ev.pointsDelta}`,
        tone: 'negative',
      };
    case 'nil_set':
      return {
        id: `${ev.type}-${idx}-${Date.now()}`,
        title: 'NIL BUSTED!',
        sub: `${ev.actorLabel} took a trick on a Nil bid`,
        pts: `${ev.pointsDelta}`,
        tone: 'negative',
      };
    case 'ten_for_200':
      return {
        id: `${ev.type}-${idx}-${Date.now()}`,
        title: '10 FOR 200!',
        sub: `${ev.actorLabel} crushed a double-digit bid`,
        pts: '+200',
        tone: 'positive',
      };
    case 'bagged':
      return {
        id: `${ev.type}-${idx}-${Date.now()}`,
        title: 'SANDBAGGED!',
        sub: `${ev.actorLabel} hit the bag penalty limit`,
        pts: `${ev.pointsDelta}`,
        tone: 'negative',
      };
    case 'set':
    default:
      return {
        id: `${ev.type}-${idx}-${Date.now()}`,
        title: 'SET!',
        sub: `${ev.actorLabel} came up short of their bid`,
        pts: `${ev.pointsDelta}`,
        tone: 'negative',
      };
  }
}

export function TableView({
  room,
  allRooms,
  profiles,
  currentProfile,
  onExitTable,
  onOpenRoomCode,
  onSwitchLocalProfile,
}: TableViewProps) {
  const [showQr, setShowQr] = useState(false);
  const [showScorecard, setShowScorecard] = useState(false);
  const [proxySeat, setProxySeat] = useState<SeatIndex | null>(null);
  const [hostEditingBidSeat, setHostEditingBidSeat] = useState<SeatIndex | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [banners, setBanners] = useState<ActiveBanner[]>([]);
  const [burst, setBurst] = useState<{ key: string; intensity: 'normal' | 'victory' } | null>(null);

  const prevRoundCountRef = useRef<number>(room.rounds.length);
  const prevBidCountRef = useRef<number>(Object.keys(room.current_bids).length);
  const prevStatusRef = useRef<string>(room.status);

  const isHost = room.host_profile_id === currentProfile.id;
  const mySeatIndex = useMemo<SeatIndex | null>(() => {
    const idx = room.seats.findIndex((s) => s?.profileId === currentProfile.id);
    return idx >= 0 ? (idx as SeatIndex) : null;
  }, [room.seats, currentProfile.id]);

  const visualSeats = useMemo(() => getVisualSeatMapping(mySeatIndex), [mySeatIndex]);
  const scores = useMemo(() => getLatestScores(room.mode, room.rounds), [room.mode, room.rounds]);
  const bags = useMemo(() => getLatestBags(room.mode, room.rounds), [room.mode, room.rounds]);
  const activeBidderSeat = useMemo(
    () => (room.status === 'bidding' ? getActiveBidderSeat(room.dealer_seat, room.current_bids) : null),
    [room.status, room.dealer_seat, room.current_bids]
  );
  const trickCheck = useMemo(() => getTotalTricksEntered(room.current_tricks), [room.current_tricks]);
  const totalBids = useMemo(() => getTotalBids(room.current_bids), [room.current_bids]);
  const firstLeadSeat = ((room.dealer_seat + 1) % 4) as SeatIndex;

  const sessionStandings = useMemo(
    () => computeCareerStats(allRooms, profiles, room.session_id),
    [allRooms, profiles, room.session_id]
  );

  // Trigger sound effects, banners, and celebration bursts on live updates
  useEffect(() => {
    const bidCount = Object.keys(room.current_bids).length;
    if (bidCount > prevBidCountRef.current && room.status === 'bidding') {
      playChipSound();
    } else if (prevStatusRef.current === 'bidding' && room.status === 'playing') {
      playDealChime();
    }
    prevBidCountRef.current = bidCount;

    if (room.rounds.length > prevRoundCountRef.current) {
      const latest = room.rounds[room.rounds.length - 1];
      const hasBigWin = latest.events.some(
        (e) => e.type === 'nil_made' || e.type === 'blind_nil_made' || e.type === 'ten_for_200'
      );

      if (room.status === 'finished') {
        playVictoryFanfare();
        setBurst({ key: `win-${Date.now()}`, intensity: 'victory' });
      } else if (hasBigWin) {
        playNilMade();
        setBurst({ key: `nil-${Date.now()}`, intensity: 'normal' });
      } else if (latest.events.some((e) => e.type === 'bagged')) {
        playBaggedSound();
      } else if (
        latest.events.some(
          (e) => e.type === 'set' || e.type === 'nil_set' || e.type === 'blind_nil_set'
        )
      ) {
        playSetSound();
      } else {
        playDealChime();
      }

      if (latest.events.length > 0) {
        const nextBanners = latest.events.slice(0, 3).map(eventToBanner);
        setBanners(nextBanners);
        const timer = window.setTimeout(() => {
          setBanners([]);
          setBurst(null);
        }, 4600);
        prevRoundCountRef.current = room.rounds.length;
        prevStatusRef.current = room.status;
        return () => window.clearTimeout(timer);
      } else if (room.status === 'finished') {
        const timer = window.setTimeout(() => setBurst(null), 4200);
        prevRoundCountRef.current = room.rounds.length;
        prevStatusRef.current = room.status;
        return () => window.clearTimeout(timer);
      }
    }

    prevRoundCountRef.current = room.rounds.length;
    prevStatusRef.current = room.status;
  }, [room.rounds, room.current_bids, room.status]);

  useEffect(() => {
    setHostEditingBidSeat(null);
    if (room.status !== 'tricks') {
      setProxySeat(null);
    }
  }, [room.status, room.current_round]);

  const runAction = async (fn: () => Promise<unknown>) => {
    setError(null);
    setBusy(true);
    try {
      await fn();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Action failed.');
    } finally {
      setBusy(false);
    }
  };

  const handleSeatClick = (seatIdx: SeatIndex) => {
    const occupant = room.seats[seatIdx];
    if (room.status === 'lobby') {
      if (!occupant) {
        playSoftTap();
        runAction(() => claimSeat(room.code, seatIdx, currentProfile));
      } else if (occupant.profileId === currentProfile.id || isHost) {
        if (occupant.profileId !== room.host_profile_id) {
          playSoftTap();
          runAction(() => vacateSeat(room.code, seatIdx));
        }
      }
      return;
    }

    if (isHost && room.status === 'playing') {
      setHostEditingBidSeat(seatIdx);
    } else if (isHost && room.status === 'tricks') {
      setProxySeat(seatIdx);
    }
  };

  const renderSeatPod = (seatIdx: SeatIndex, slotPosition: 'top' | 'left' | 'right' | 'bottom') => {
    const seat = room.seats[seatIdx];
    const team = getTeamForSeat(seatIdx);
    const isDealer = room.dealer_seat === seatIdx;
    const isActiveTurn = room.status === 'bidding' && activeBidderSeat === seatIdx;
    const bidEntry = room.current_bids[seatIdx];
    const tricksVal = room.current_tricks[seatIdx];
    const isMe = seat?.profileId === currentProfile.id;
    const isSeatHost = seat?.profileId === room.host_profile_id;
    const isInGame = room.status !== 'lobby' && room.status !== 'finished';

    if (!seat) {
      return (
        <button
          key={seatIdx}
          type="button"
          className={`seat-pod empty seat-slot-${slotPosition}`}
          disabled={room.status !== 'lobby' || busy}
          onClick={() => handleSeatClick(seatIdx)}
        >
          <span className="empty-seat-medallion">
            <UserPlus size={18} />
          </span>
          <div style={{ fontSize: '0.78rem', fontWeight: 800, color: 'var(--ivory)' }}>Take Seat</div>
          <div style={{ fontSize: '0.66rem', color: 'var(--gold-bright)', opacity: 0.88 }}>
            {room.mode === 'partners'
              ? team === 'A'
                ? 'Gold Team (N/S)'
                : 'Ivory Team (E/W)'
              : SEAT_LABELS[seatIdx]}
          </div>
        </button>
      );
    }

    const roleHint =
      slotPosition === 'bottom' && isMe
        ? 'YOU'
        : slotPosition === 'top' && room.mode === 'partners' && mySeatIndex !== null
          ? 'PARTNER'
          : isActiveTurn
            ? 'BIDDING'
            : null;

    return (
      <div
        key={seatIdx}
        className={`seat-pod seat-slot-${slotPosition} ${isActiveTurn ? 'active-turn' : ''}`}
        onClick={() => handleSeatClick(seatIdx)}
        style={{ cursor: room.status === 'lobby' || isHost ? 'pointer' : 'default' }}
        title={
          isHost && room.status === 'playing'
            ? 'Host: tap to edit bid'
            : isHost && room.status === 'tricks'
              ? 'Host: tap to enter tricks for this seat'
              : undefined
        }
      >
        {roleHint && (
          <span className={`seat-role-hint ${isActiveTurn ? 'turn-tag' : ''}`}>{roleHint}</span>
        )}

        <div className="seat-avatar-stage">
          {isInGame && (slotPosition === 'top' || slotPosition === 'bottom') && (
            <MiniCardFan active={isActiveTurn} compact={slotPosition === 'top'} />
          )}

          <div className="seat-avatar-wrap">
            <AvatarBadge avatarId={seat.avatar} size={slotPosition === 'bottom' ? 'md' : 'sm'} />
            {isDealer && (
              <span className="dealer-chip" title="Dealer">
                D
              </span>
            )}
            {isSeatHost && (
              <span className="host-crown-dot" title="Table Host">
                ♛
              </span>
            )}
          </div>
        </div>

        <div
          className={`seat-name-plate ${room.mode === 'partners' ? (team === 'A' ? 'team-a' : 'team-b') : ''}`}
        >
          <span>{seat.name}</span>
        </div>

        <div className="seat-chips-row tabular">
          {bidEntry && (
            <span
              className={`bid-card-chip pop-in ${
                bidEntry.bid === 0 ? (bidEntry.blindNil ? 'blind' : 'nil') : ''
              }`}
            >
              <span className="chip-spade">♠</span>
              {bidEntry.bid === 0 ? formatBidLabel(bidEntry) : `Bid ${bidEntry.bid}`}
            </span>
          )}
          {room.status === 'tricks' && typeof tricksVal === 'number' && (
            <span className="tricks-chip pop-in">Won {tricksVal}</span>
          )}
        </div>
      </div>
    );
  };

  const targetBidSeat: SeatIndex | null =
    hostEditingBidSeat !== null
      ? hostEditingBidSeat
      : room.status === 'bidding' && activeBidderSeat !== null
        ? activeBidderSeat === mySeatIndex || (isHost && proxySeat === activeBidderSeat)
          ? activeBidderSeat
          : null
        : null;

  const activeTrickSeat: SeatIndex | null =
    room.status === 'tricks'
      ? isHost && proxySeat !== null
        ? proxySeat
        : mySeatIndex
      : null;

  const teamABid = (room.current_bids[0]?.bid ?? 0) + (room.current_bids[2]?.bid ?? 0);
  const teamBBid = (room.current_bids[1]?.bid ?? 0) + (room.current_bids[3]?.bid ?? 0);
  const filledSeatsCount = room.seats.filter(Boolean).length;
  const bidOrder = getBidOrder(room.dealer_seat);

  return (
    <div className="table-page">
      <CelebrationBurst activeKey={burst?.key ?? null} intensity={burst?.intensity} />

      {/* Animated Casino Event Banners */}
      {banners.length > 0 && (
        <div className="event-banner-overlay">
          {banners.map((b) => (
            <div
              key={b.id}
              className={`event-banner ${b.tone}`}
              onClick={() => setBanners((prev) => prev.filter((x) => x.id !== b.id))}
            >
              <div>
                <div className="event-banner-title">{b.title}</div>
                <div className="event-banner-sub">{b.sub}</div>
              </div>
              <div className="event-banner-pts tabular">{b.pts}</div>
            </div>
          ))}
        </div>
      )}

      {/* Top Table HUD */}
      <div className="table-hud">
        <div className="table-hud-left">
          <button type="button" className="btn btn-surface btn-sm" onClick={onExitTable}>
            <ArrowLeft size={15} /> Lobby
          </button>

          <button
            type="button"
            className="room-invite-pill"
            onClick={() => setShowQr(true)}
            title="Show QR Code & Invite Link"
          >
            <QrCode size={15} />
            <span className="code">{room.code}</span>
          </button>

          <span className="round-badge tabular">
            {room.status === 'lobby'
              ? 'Seating'
              : room.status === 'finished'
                ? `Final · ${room.rounds.length} Rds`
                : `Round ${room.current_round}`}
          </span>
        </div>

        <div className="table-hud-right">
          <button
            type="button"
            className="btn btn-surface btn-sm"
            onClick={() => setShowScorecard(true)}
          >
            <ClipboardList size={15} /> Scorecard
          </button>
        </div>
      </div>

      {error && (
        <div className="error-alert" style={{ marginBottom: 0 }}>
          {error}
        </div>
      )}

      {/* Tournament Scoreboard Marquee */}
      {room.mode === 'partners' ? (
        <div className="scoreboard-marquee partners tabular">
          {(['A', 'B'] as const).map((teamKey) => {
            const score = scores[teamKey] ?? 0;
            const teamBags = bags[teamKey] ?? 0;
            const otherKey = teamKey === 'A' ? 'B' : 'A';
            const isLeading = score > (scores[otherKey] ?? 0);
            const pct = Math.max(0, Math.min(100, (score / room.rules.targetScore) * 100));
            const bagWarn =
              room.rules.bagPenaltyThreshold > 0 &&
              teamBags >= room.rules.bagPenaltyThreshold - 2;

            return (
              <div
                key={teamKey}
                className={`score-plaque ${teamKey === 'A' ? 'team-a' : 'team-b'} ${isLeading ? 'leading' : ''}`}
              >
                <div className="score-plaque-top">
                  <span className="score-plaque-name">
                    <span className={`team-gem ${teamKey === 'A' ? 'gold' : 'ivory'}`} />
                    {room.team_names[teamKey]}
                  </span>
                  <span className="score-plaque-value">{score}</span>
                </div>
                <div className="score-plaque-meta">
                  <span>Goal {room.rules.targetScore}</span>
                  <span className={`bags-pill ${bagWarn ? 'warn' : ''}`}>
                    {teamBags}
                    {room.rules.bagPenaltyThreshold > 0 ? `/${room.rules.bagPenaltyThreshold}` : ''}{' '}
                    bags
                  </span>
                </div>
                <div className="score-progress">
                  <div className="score-progress-fill" style={{ width: `${pct}%` }} />
                </div>
              </div>
            );
          })}
          <div className="marquee-vs-diamond" aria-hidden="true">
            <span>VS</span>
          </div>
        </div>
      ) : (
        <div className="scoreboard-ribbon cutthroat tabular">
          {[0, 1, 2, 3].map((s) => {
            const key = String(s);
            const score = scores[key] ?? 0;
            const pBags = bags[key] ?? 0;
            const maxScore = Math.max(...[0, 1, 2, 3].map((i) => scores[String(i)] ?? 0));
            const isLeading = score === maxScore && score > 0;
            return (
              <div
                key={s}
                className={`score-plaque ${s % 2 === 0 ? 'team-a' : 'team-b'} ${isLeading ? 'leading' : ''}`}
              >
                <div className="score-plaque-top">
                  <span className="score-plaque-name">
                    {room.seats[s]?.name ?? SEAT_LABELS[s as SeatIndex]}
                  </span>
                  <span className="score-plaque-value" style={{ fontSize: '1.25rem' }}>
                    {score}
                  </span>
                </div>
                <div className="score-plaque-meta">
                  <span>Goal {room.rules.targetScore}</span>
                  <span className="bags-pill">{pBags}b</span>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Padded Mahogany & Leather Spades Plus Arena */}
      <div className="felt-arena-frame">
        <div className="rail-brass-stud tl" aria-hidden="true" />
        <div className="rail-brass-stud tr" aria-hidden="true" />
        <div className="rail-brass-stud bl" aria-hidden="true" />
        <div className="rail-brass-stud br" aria-hidden="true" />

        <div className="felt-arena">
          <div className="felt-spotlight" aria-hidden="true" />
          <img
            src="/assets/table_crest_emblem.jpg"
            alt=""
            aria-hidden="true"
            className="felt-crest-art"
          />

          {renderSeatPod(visualSeats.top, 'top')}
          {renderSeatPod(visualSeats.left, 'left')}
          {renderSeatPod(visualSeats.right, 'right')}
          {renderSeatPod(visualSeats.bottom, 'bottom')}

          {/* Center Table Stage */}
          <div className="table-center-stage">
            {room.status === 'lobby' && (
              <div className="center-pill-card">
                <div className="center-kicker">
                  {room.mode === 'partners'
                    ? '2v2 Partnerships · Across = Partners'
                    : '4-Player Cutthroat'}
                </div>
                <div className="center-headline">{filledSeatsCount} / 4 Players Seated</div>
                <div className="center-sub">
                  Tap an open seat around the rail, or share the QR code so friends join on their phones.
                </div>

                <div style={{ display: 'flex', flexDirection: 'column', gap: 8, marginTop: 12 }}>
                  <button
                    type="button"
                    className="btn btn-ivory btn-sm btn-full"
                    onClick={() => setShowQr(true)}
                  >
                    <QrCode size={15} /> Show QR &amp; Room Code ({room.code})
                  </button>

                  {isHost && (
                    <>
                      <button
                        type="button"
                        className="btn btn-surface btn-sm btn-full"
                        disabled={busy}
                        onClick={() => runAction(() => rotateLobbyDealer(room.code))}
                      >
                        <Dices size={15} /> First Dealer:{' '}
                        {room.seats[room.dealer_seat]?.name ?? SEAT_LABELS[room.dealer_seat]}
                      </button>

                      {!isSupabaseConfigured && filledSeatsCount < 4 && (
                        <button
                          type="button"
                          className="btn btn-surface btn-sm btn-full"
                          disabled={busy}
                          onClick={() => runAction(() => fillSamplePlayers(room.code))}
                        >
                          <Users size={15} /> Fill Demo Players (Preview)
                        </button>
                      )}

                      <button
                        id="start-game-btn"
                        type="button"
                        className="btn btn-gold btn-full"
                        disabled={busy || filledSeatsCount < 4}
                        onClick={() => runAction(() => startGame(room.code))}
                      >
                        <Play size={16} /> Deal Cards &amp; Start
                      </button>
                    </>
                  )}
                </div>
              </div>
            )}

            {room.status === 'bidding' && (
              <div className="center-pill-card">
                <div className="center-kicker">Round {room.current_round} · Bidding</div>
                <div className="center-headline">
                  {activeBidderSeat !== null
                    ? activeBidderSeat === mySeatIndex
                      ? 'Your Turn to Bid!'
                      : `${room.seats[activeBidderSeat]?.name ?? 'Player'}'s Turn`
                    : 'All Bids In'}
                </div>
                <div className="center-sub tabular">
                  Table Total: <strong>{totalBids}</strong> / 13 tricks
                </div>
                <div className="bid-order-pills">
                  {bidOrder.map((s) => {
                    const done = Boolean(room.current_bids[s]);
                    const active = activeBidderSeat === s;
                    return (
                      <span
                        key={s}
                        className={`order-pill ${active ? 'active' : done ? 'done' : ''}`}
                      >
                        {room.seats[s]?.name?.split(' ')[0]}
                        {done ? ` · ${formatBidLabel(room.current_bids[s])}` : ''}
                      </span>
                    );
                  })}
                </div>
              </div>
            )}

            {room.status === 'playing' && (
              <div className="center-pill-card playing-stage">
                <CenterTrickFan />
                <div className="center-kicker">Hand in Progress · Round {room.current_round}</div>
                <div className="center-headline">Play Your Hand!</div>
                <div className="center-sub">
                  <strong>{room.seats[firstLeadSeat]?.name}</strong> leads · Table Bid{' '}
                  <strong className="tabular">{totalBids} / 13</strong>
                </div>

                {room.mode === 'partners' && (
                  <div className="team-bid-summary tabular">
                    <span className="team-bid-pill gold">
                      Gold Bid: <strong>{teamABid}</strong>
                    </span>
                    <span className="team-bid-pill ivory">
                      Ivory Bid: <strong>{teamBBid}</strong>
                    </span>
                  </div>
                )}

                <button
                  id="begin-tricks-btn"
                  type="button"
                  className="btn btn-gold btn-full"
                  style={{ marginTop: 12 }}
                  disabled={busy}
                  onClick={() => {
                    playSoftTap();
                    runAction(() => beginTrickEntry(room.code));
                  }}
                >
                  Hand Finished — Enter Tricks <ArrowRight size={16} />
                </button>
              </div>
            )}

            {room.status === 'tricks' && (
              <div className="center-pill-card">
                <div className="center-kicker">Round {room.current_round} · Count Books</div>
                <div className="center-headline">Enter Tricks Won</div>
                <div className="center-sub">
                  Each player enters their books. All 4 must total 13.
                </div>

                <div
                  className={`trick-sum-pill tabular ${
                    trickCheck.isValid
                      ? 'valid'
                      : trickCheck.countEntered === 4 || trickCheck.sum > 13
                        ? 'invalid'
                        : 'pending'
                  }`}
                >
                  {trickCheck.isValid ? (
                    <>
                      <CheckCircle2 size={15} /> All 4 Entered · 13 / 13 Ready
                    </>
                  ) : trickCheck.sum > 13 || trickCheck.countEntered === 4 ? (
                    <>
                      <AlertTriangle size={15} /> Total is {trickCheck.sum} / 13 — Fix count
                    </>
                  ) : (
                    <>
                      {trickCheck.countEntered}/4 Entered · Total: {trickCheck.sum} / 13
                    </>
                  )}
                </div>

                <button
                  id="score-round-btn"
                  type="button"
                  className="btn btn-gold btn-full"
                  style={{ marginTop: 12 }}
                  disabled={busy || !trickCheck.isValid}
                  onClick={() => runAction(() => scoreCurrentRound(room.code))}
                >
                  <Sparkles size={16} /> Lock &amp; Score Round {room.current_round}
                </button>
              </div>
            )}

            {room.status === 'finished' && room.winner && (
              <div className="center-pill-card victory-plaque">
                <div className="victory-trophy-halo">
                  <Trophy size={26} />
                </div>
                <div className="center-kicker">Champions · {room.rounds.length} Rounds</div>
                <div className="center-headline" style={{ color: 'var(--gold-bright)', fontSize: '1.25rem' }}>
                  {room.winner.label} Wins!
                </div>
                <div className="center-sub tabular">
                  {room.mode === 'partners'
                    ? `${room.team_names.A}: ${room.winner.finalScores.A}  ·  ${room.team_names.B}: ${room.winner.finalScores.B}`
                    : [0, 1, 2, 3]
                        .map((s) => `${room.seats[s]?.name}: ${room.winner?.finalScores[String(s)]}`)
                        .join(' · ')}
                </div>

                {room.rematch_room_code ? (
                  <button
                    type="button"
                    className="btn btn-gold btn-full"
                    style={{ marginTop: 12 }}
                    onClick={() => onOpenRoomCode(room.rematch_room_code!)}
                  >
                    Join Rematch Table ({room.rematch_room_code}) <ArrowRight size={16} />
                  </button>
                ) : isHost ? (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 8, marginTop: 12 }}>
                    <button
                      type="button"
                      className="btn btn-gold btn-full"
                      disabled={busy}
                      onClick={() =>
                        runAction(async () => {
                          const next = await createRematch(room.code, false);
                          onOpenRoomCode(next.code);
                        })
                      }
                    >
                      <RefreshCw size={15} /> Rematch (Same Teams)
                    </button>
                    {room.mode === 'partners' && (
                      <button
                        type="button"
                        className="btn btn-ivory btn-sm btn-full"
                        disabled={busy}
                        onClick={() =>
                          runAction(async () => {
                            const next = await createRematch(room.code, true);
                            onOpenRoomCode(next.code);
                          })
                        }
                      >
                        <Shuffle size={15} /> Rematch (Swap Partners)
                      </button>
                    )}
                  </div>
                ) : (
                  <div style={{ marginTop: 10, fontSize: '0.78rem', color: 'var(--text-muted)' }}>
                    Waiting for host to deal a rematch...
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Tactile Playing-Card Bid Picker Dock */}
      {targetBidSeat !== null && (
        <div className="action-dock">
          <div className="dock-header">
            <div className="dock-title">
              <span className="dock-suit-emblem">♠</span>
              {hostEditingBidSeat !== null
                ? `Host Edit Bid — ${room.seats[targetBidSeat]?.name}`
                : targetBidSeat === mySeatIndex
                  ? 'Place Your Bid'
                  : `Host Proxy Bid — ${room.seats[targetBidSeat]?.name}`}
            </div>
            {(hostEditingBidSeat !== null || (isHost && proxySeat !== null)) && (
              <button
                type="button"
                className="btn btn-surface btn-sm"
                onClick={() => {
                  setHostEditingBidSeat(null);
                  setProxySeat(null);
                }}
              >
                <X size={14} /> Cancel
              </button>
            )}
          </div>

          <div className="nil-row">
            <button
              type="button"
              className="nil-btn nil"
              disabled={busy}
              onClick={() =>
                runAction(async () => {
                  await submitBid({
                    roomCode: room.code,
                    seatIndex: targetBidSeat,
                    bid: 0,
                    blindNil: false,
                    isHostOverride:
                      isHost && (hostEditingBidSeat !== null || targetBidSeat !== mySeatIndex),
                  });
                  setHostEditingBidSeat(null);
                  setProxySeat(null);
                })
              }
            >
              <span>♠</span> Nil <small>(+{room.rules.nilPoints})</small>
            </button>

            <button
              type="button"
              className="nil-btn blind-nil"
              disabled={busy || !canBidBlindNil(room, targetBidSeat)}
              onClick={() =>
                runAction(async () => {
                  await submitBid({
                    roomCode: room.code,
                    seatIndex: targetBidSeat,
                    bid: 0,
                    blindNil: true,
                    isHostOverride:
                      isHost && (hostEditingBidSeat !== null || targetBidSeat !== mySeatIndex),
                  });
                  setHostEditingBidSeat(null);
                  setProxySeat(null);
                })
              }
            >
              <span>★</span> Blind Nil <small>(+{room.rules.blindNilPoints})</small>
            </button>
          </div>

          <div className="number-pad-grid tabular">
            {Array.from({ length: 13 }, (_, idx) => idx + 1).map((num) => {
              const minFloor = getMinAllowedBidForSeat(room, targetBidSeat);
              const disabledByMin = hostEditingBidSeat === null && num < minFloor;
              const isSelected = room.current_bids[targetBidSeat]?.bid === num;
              return (
                <PlayingCardNumButton
                  key={num}
                  value={num}
                  suit="♠"
                  selected={isSelected}
                  disabled={busy || disabledByMin}
                  title={
                    disabledByMin ? `Team minimum bid requires at least ${minFloor}` : undefined
                  }
                  onClick={() =>
                    runAction(async () => {
                      await submitBid({
                        roomCode: room.code,
                        seatIndex: targetBidSeat,
                        bid: num,
                        blindNil: false,
                        isHostOverride:
                          isHost && (hostEditingBidSeat !== null || targetBidSeat !== mySeatIndex),
                      });
                      setHostEditingBidSeat(null);
                      setProxySeat(null);
                    })
                  }
                />
              );
            })}
          </div>
        </div>
      )}

      {/* Waiting on other bidder strip */}
      {room.status === 'bidding' && activeBidderSeat !== null && targetBidSeat === null && (
        <div
          className="action-dock"
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 12,
            flexWrap: 'wrap',
          }}
        >
          <div style={{ fontSize: '0.9rem', color: 'var(--text-secondary)' }}>
            Waiting for{' '}
            <strong style={{ color: 'var(--gold-bright)' }}>
              {room.seats[activeBidderSeat]?.name}
            </strong>{' '}
            to lock in their bid...
          </div>
          {isHost && (
            <button
              type="button"
              className="btn btn-surface btn-sm"
              onClick={() => setProxySeat(activeBidderSeat)}
            >
              <Crown size={14} /> Enter Bid for {room.seats[activeBidderSeat]?.name} (Proxy)
            </button>
          )}
        </div>
      )}

      {/* Playing-Card Trick Entry Dock */}
      {room.status === 'tricks' && activeTrickSeat !== null && (
        <div className="action-dock">
          <div className="dock-header">
            <div className="dock-title">
              <span className="dock-suit-emblem red">♦</span>
              {activeTrickSeat === mySeatIndex
                ? 'How many tricks did YOU win?'
                : `Host Proxy Tricks — ${room.seats[activeTrickSeat]?.name}`}
            </div>

            {isHost && (
              <div className="host-bar-group">
                {([0, 1, 2, 3] as SeatIndex[]).map((s) => {
                  const hasVal = typeof room.current_tricks[s] === 'number';
                  return (
                    <button
                      key={s}
                      type="button"
                      className={`proxy-seat-chip ${activeTrickSeat === s ? 'selected' : ''}`}
                      onClick={() => setProxySeat(s)}
                    >
                      {room.seats[s]?.name?.split(' ')[0]}
                      {hasVal ? `: ${room.current_tricks[s]}` : ''}
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          <div className="number-pad-grid tabular">
            {Array.from({ length: 14 }, (_, num) => {
              const selected = room.current_tricks[activeTrickSeat] === num;
              return (
                <PlayingCardNumButton
                  key={num}
                  value={num}
                  suit="♦"
                  selected={selected}
                  disabled={busy}
                  onClick={() => {
                    playSoftTap();
                    runAction(async () => {
                      await submitTricks({
                        roomCode: room.code,
                        seatIndex: activeTrickSeat,
                        tricks: num,
                      });
                      if (isHost && activeTrickSeat !== mySeatIndex) {
                        const nextMissing = ([0, 1, 2, 3] as SeatIndex[]).find(
                          (s) => s !== activeTrickSeat && typeof room.current_tricks[s] !== 'number'
                        );
                        if (nextMissing !== undefined) setProxySeat(nextMissing);
                      }
                    });
                  }}
                />
              );
            })}
          </div>
        </div>
      )}

      {/* Tonight's Game Night Standings Card on Finished Table */}
      {room.status === 'finished' && sessionStandings.length > 0 && (
        <div className="panel-card" style={{ padding: 16 }}>
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              marginBottom: 10,
            }}
          >
            <div
              style={{
                fontFamily: 'var(--font-display)',
                fontSize: '0.96rem',
                color: 'var(--gold-bright)',
              }}
            >
              Tonight&apos;s Session Standings
            </div>
            <span style={{ fontSize: '0.76rem', color: 'var(--text-muted)' }}>
              {
                allRooms.filter(
                  (r) => r.session_id === room.session_id && r.status === 'finished'
                ).length
              }{' '}
              games tonight
            </span>
          </div>
          <div
            style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))',
              gap: 8,
            }}
          >
            {sessionStandings.map((st, idx) => (
              <div
                key={st.profileId}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: 8,
                  padding: '8px 10px',
                  borderRadius: 12,
                  background: 'rgba(0,0,0,0.32)',
                  border:
                    idx === 0
                      ? '1px solid var(--border-gold)'
                      : '1px solid rgba(255,255,255,0.08)',
                }}
              >
                <AvatarBadge avatarId={st.avatar} size="xs" />
                <div style={{ minWidth: 0 }}>
                  <div
                    style={{
                      fontSize: '0.84rem',
                      fontWeight: 700,
                      overflow: 'hidden',
                      textOverflow: 'ellipsis',
                    }}
                  >
                    {st.name}
                  </div>
                  <div
                    className="tabular"
                    style={{ fontSize: '0.74rem', color: 'var(--gold-bright)', fontWeight: 700 }}
                  >
                    {st.wins}W – {st.losses}L ({st.winRate}%)
                  </div>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Host Superpower Controls & Local Preview Phone Switcher */}
      {(isHost || (!isSupabaseConfigured && room.seats.some(Boolean))) && room.status !== 'lobby' && (
        <div className="host-bar">
          {isHost && (
            <div className="host-bar-group">
              <span className="host-label">
                <Crown size={12} style={{ verticalAlign: '-2px', marginRight: 3 }} />
                Host
              </span>
              {(room.status === 'bidding' || room.status === 'playing') &&
                Object.keys(room.current_bids).length > 0 && (
                  <button
                    type="button"
                    className="btn btn-surface btn-sm"
                    disabled={busy}
                    onClick={() => runAction(() => undoLastBid(room.code))}
                  >
                    <RotateCcw size={13} /> Undo Bid
                  </button>
                )}
              {room.rounds.length > 0 && (
                <button
                  type="button"
                  className="btn btn-danger btn-sm"
                  disabled={busy}
                  onClick={() => runAction(() => undoLastRound(room.code))}
                >
                  <RotateCcw size={13} /> Undo Last Round
                </button>
              )}
              {room.status === 'playing' && (
                <span style={{ fontSize: '0.74rem', color: 'var(--text-muted)' }}>
                  (Tap any seat to edit bid)
                </span>
              )}
            </div>
          )}

          {!isSupabaseConfigured && onSwitchLocalProfile && (
            <div className="host-bar-group">
              <span className="host-label">Test POV:</span>
              {room.seats.map((seat, idx) =>
                seat ? (
                  <button
                    key={idx}
                    type="button"
                    className={`proxy-seat-chip ${seat.profileId === currentProfile.id ? 'selected' : ''}`}
                    onClick={() => onSwitchLocalProfile(seat.profileId)}
                  >
                    {seat.name}
                  </button>
                ) : null
              )}
            </div>
          )}
        </div>
      )}

      {showQr && <QrInviteModal roomCode={room.code} onClose={() => setShowQr(false)} />}
      {showScorecard && <ScorecardModal room={room} onClose={() => setShowScorecard(false)} />}
    </div>
  );
}
