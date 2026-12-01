import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  Bot,
  CheckCircle2,
  ClipboardList,
  Crown,
  Dices,
  Eye,
  History,
  Maximize2,
  Minimize2,
  Play,
  QrCode,
  RefreshCw,
  RotateCcw,
  Shuffle,
  Sparkles,
  Trophy,
  UserPlus,
  Users,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import {
  playBaggedSound,
  playCardSnap,
  playChipSound,
  playDealChime,
  playNilMade,
  playSetSound,
  playSoftTap,
  playSpadesBroken,
  playTrickSweep,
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
  collectCompletedTrick,
  createRematch,
  fillEmptySeatsWithBots,
  fillSamplePlayers,
  playVirtualCard,
  revealVirtualHand,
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
import {
  chooseBotBid,
  chooseBotCard,
  formatRank,
  getLegalCards,
  SUIT_SYMBOL,
} from '../lib/virtualDeck';
import type { Profile, Room, RoundEvent, SeatIndex } from '../types/spades';
import { AvatarBadge } from './AvatarBadge';
import { CenterTrickFan, MiniCardFan, PlayingCardNumButton } from './CardProps';
import { CelebrationBurst } from './CelebrationBurst';
import { QrInviteModal } from './QrInviteModal';
import { ScorecardModal } from './ScorecardModal';
import { VirtualPlayCard } from './VirtualPlayCard';

interface TableViewProps {
  room: Room;
  allRooms: Room[];
  profiles: Profile[];
  currentProfile: Profile;
  muted?: boolean;
  onToggleMute?: () => void;
  isFullscreen?: boolean;
  fullscreenSupported?: boolean;
  onToggleFullscreen?: () => void;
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
  muted,
  onToggleMute,
  isFullscreen,
  fullscreenSupported,
  onToggleFullscreen,
  onExitTable,
  onOpenRoomCode,
  onSwitchLocalProfile,
}: TableViewProps) {
  const [showQr, setShowQr] = useState(false);
  const [showScorecard, setShowScorecard] = useState(false);
  const [showLastTrick, setShowLastTrick] = useState(false);
  const [proxySeat, setProxySeat] = useState<SeatIndex | null>(null);
  const [hostEditingBidSeat, setHostEditingBidSeat] = useState<SeatIndex | null>(null);
  const [selectedCardId, setSelectedCardId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [banners, setBanners] = useState<ActiveBanner[]>([]);
  const [burst, setBurst] = useState<{ key: string; intensity: 'normal' | 'victory' } | null>(null);

  const prevRoundCountRef = useRef<number>(room.rounds.length);
  const prevBidCountRef = useRef<number>(Object.keys(room.current_bids).length);
  const prevStatusRef = useRef<string>(room.status);
  const prevTrickLenRef = useRef<number>(room.virtual_state?.currentTrick.length ?? 0);
  const prevSpadesBrokenRef = useRef<boolean>(room.virtual_state?.spadesBroken ?? false);

  const isVirtual = room.rules.tableType === 'virtual';
  const vs = room.virtual_state ?? null;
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

  // Determine whose virtual hand to display at the bottom (usually yours; if host proxying a seat, or spectating, falls back cleanly)
  const myHand = useMemo(
    () => (isVirtual && vs && mySeatIndex !== null ? vs.hands[mySeatIndex] ?? [] : []),
    [isVirtual, vs, mySeatIndex]
  );

  const isMyVirtualPlayTurn = Boolean(
    isVirtual &&
      room.status === 'playing' &&
      vs &&
      !vs.trickComplete &&
      mySeatIndex !== null &&
      vs.turnSeat === mySeatIndex
  );

  const legalCardIds = useMemo(() => {
    if (!isMyVirtualPlayTurn || !vs) return new Set<string>();
    return new Set(
      getLegalCards(myHand, vs.currentTrick, vs.spadesBroken).map((c) => c.id)
    );
  }, [isMyVirtualPlayTurn, vs, myHand]);

  // Clear selected card when turn or trick advances
  useEffect(() => {
    setSelectedCardId(null);
  }, [vs?.trickNumber, vs?.turnSeat, room.status, room.current_round]);

  // Trigger sound effects, banners, and celebration bursts on live updates
  useEffect(() => {
    const bidCount = Object.keys(room.current_bids).length;
    if (bidCount > prevBidCountRef.current && room.status === 'bidding') {
      playChipSound();
    } else if (prevStatusRef.current === 'bidding' && room.status === 'playing') {
      playDealChime();
    }
    prevBidCountRef.current = bidCount;

    // Virtual card play sounds + Spades Broken banner
    const curTrickLen = vs?.currentTrick.length ?? 0;
    const curBroken = vs?.spadesBroken ?? false;
    if (isVirtual && room.status === 'playing') {
      if (curBroken && !prevSpadesBrokenRef.current) {
        playSpadesBroken();
        const sbBanner: ActiveBanner = {
          id: `spades-broken-${Date.now()}`,
          title: '♠ SPADES BROKEN!',
          sub: 'Spades can now be led on any trick',
          pts: '♠',
          tone: 'positive',
        };
        setBanners([sbBanner]);
        window.setTimeout(() => {
          setBanners((prev) => prev.filter((b) => b.id !== sbBanner.id));
        }, 2800);
      } else if (curTrickLen > prevTrickLenRef.current) {
        playCardSnap();
      } else if (curTrickLen === 0 && prevTrickLenRef.current === 4) {
        playTrickSweep();
      }
    }
    prevTrickLenRef.current = curTrickLen;
    prevSpadesBrokenRef.current = curBroken;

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
  }, [room.rounds, room.current_bids, room.status, isVirtual, vs?.currentTrick.length, vs?.spadesBroken]);

  useEffect(() => {
    setHostEditingBidSeat(null);
    if (room.status !== 'tricks') {
      setProxySeat(null);
    }
  }, [room.status, room.current_round]);

  // ==========================================
  // Virtual Mode: Host-driven Bot AI & Trick Sweep Automation
  // ==========================================
  useEffect(() => {
    if (!isVirtual || !vs || !isHost) return;

    // 1. Auto-sweep completed 4-card trick after 1.4s so players see all 4 cards & winner
    if (room.status === 'playing' && vs.trickComplete) {
      const timer = window.setTimeout(() => {
        collectCompletedTrick(room.code).catch(() => {});
      }, 1400);
      return () => window.clearTimeout(timer);
    }

    // 2. Bot bidding turn
    if (room.status === 'bidding' && activeBidderSeat !== null) {
      const seat = room.seats[activeBidderSeat];
      if (seat?.isBot) {
        const hand = vs.hands[activeBidderSeat] ?? [];
        const timer = window.setTimeout(() => {
          const decision = chooseBotBid(hand, room, activeBidderSeat);
          submitBid({
            roomCode: room.code,
            seatIndex: activeBidderSeat,
            bid: decision.bid,
            blindNil: decision.blindNil,
            isHostOverride: true,
          }).catch(() => {});
        }, 720);
        return () => window.clearTimeout(timer);
      }
    }

    // 3. Bot card play turn
    if (room.status === 'playing' && !vs.trickComplete) {
      const seat = room.seats[vs.turnSeat];
      if (seat?.isBot) {
        const hand = vs.hands[vs.turnSeat] ?? [];
        if (hand.length > 0) {
          const timer = window.setTimeout(() => {
            const card = chooseBotCard(hand, vs, room, vs.turnSeat);
            if (card) {
              playVirtualCard({
                roomCode: room.code,
                seatIndex: vs.turnSeat,
                cardId: card.id,
              }).catch(() => {});
            }
          }, 680);
          return () => window.clearTimeout(timer);
        }
      }
    }
  }, [
    isVirtual,
    isHost,
    room,
    vs,
    activeBidderSeat,
  ]);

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

    if (!isVirtual && isHost && room.status === 'playing') {
      setHostEditingBidSeat(seatIdx);
    } else if (!isVirtual && isHost && room.status === 'tricks') {
      setProxySeat(seatIdx);
    }
  };

  const handleTapHandCard = (cardId: string) => {
    if (!isMyVirtualPlayTurn || mySeatIndex === null || busy) return;
    if (!legalCardIds.has(cardId)) return;

    if (selectedCardId === cardId) {
      // Second tap on raised card plays it immediately!
      setSelectedCardId(null);
      runAction(() =>
        playVirtualCard({
          roomCode: room.code,
          seatIndex: mySeatIndex,
          cardId,
        })
      );
    } else {
      playSoftTap();
      setSelectedCardId(cardId);
    }
  };

  const renderSeatPod = (seatIdx: SeatIndex, slotPosition: 'top' | 'left' | 'right' | 'bottom') => {
    const seat = room.seats[seatIdx];
    const team = getTeamForSeat(seatIdx);
    const isDealer = room.dealer_seat === seatIdx;
    const isActiveTurn =
      (room.status === 'bidding' && activeBidderSeat === seatIdx) ||
      (isVirtual && room.status === 'playing' && vs && !vs.trickComplete && vs.turnSeat === seatIdx);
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
      isActiveTurn
        ? room.status === 'bidding'
          ? 'BIDDING'
          : 'YOUR PLAY'
        : slotPosition === 'bottom' && isMe
          ? 'YOU'
          : slotPosition === 'top' && room.mode === 'partners' && mySeatIndex !== null
            ? 'PARTNER'
            : seat.isBot
              ? 'BOT'
              : null;

    return (
      <div
        key={seatIdx}
        className={`seat-pod seat-slot-${slotPosition} ${isActiveTurn ? 'active-turn' : ''}`}
        onClick={() => handleSeatClick(seatIdx)}
        style={{ cursor: room.status === 'lobby' || (!isVirtual && isHost) ? 'pointer' : 'default' }}
      >
        {roleHint && (
          <span className={`seat-role-hint ${isActiveTurn ? 'turn-tag' : ''}`}>{roleHint}</span>
        )}

        <div className="seat-avatar-stage">
          {isInGame && (slotPosition === 'top' || (!isVirtual && slotPosition === 'bottom')) && (
            <MiniCardFan active={Boolean(isActiveTurn)} compact={slotPosition === 'top'} />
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
          {((room.status === 'tricks' && typeof tricksVal === 'number') ||
            (isVirtual && room.status === 'playing' && typeof tricksVal === 'number')) && (
            <span className="tricks-chip pop-in">Won {tricksVal}</span>
          )}
        </div>
      </div>
    );
  };

  // Determine whose bid controls are open right now
  const targetBidSeat: SeatIndex | null =
    hostEditingBidSeat !== null
      ? hostEditingBidSeat
      : room.status === 'bidding' && activeBidderSeat !== null
        ? activeBidderSeat === mySeatIndex || (isHost && proxySeat === activeBidderSeat)
          ? activeBidderSeat
          : null
        : null;

  // In Virtual Mode, check if Blind Nil is allowed & player hasn't peeked at their hand yet
  const virtualHandRevealed =
    !isVirtual ||
    !vs ||
    mySeatIndex === null ||
    Boolean(vs.revealedSeats[mySeatIndex]) ||
    !canBidBlindNil(room, mySeatIndex);

  const activeTrickSeat: SeatIndex | null =
    !isVirtual && room.status === 'tricks'
      ? isHost && proxySeat !== null
        ? proxySeat
        : mySeatIndex
      : null;

  const teamABid = (room.current_bids[0]?.bid ?? 0) + (room.current_bids[2]?.bid ?? 0);
  const teamBBid = (room.current_bids[1]?.bid ?? 0) + (room.current_bids[3]?.bid ?? 0);
  const filledSeatsCount = room.seats.filter(Boolean).length;
  const bidOrder = getBidOrder(room.dealer_seat);

  const selectedCardObj = myHand.find((c) => c.id === selectedCardId) ?? null;

  // Map current trick cards to spatial felt positions (top / left / right / bottom)
  const trickBySlot = useMemo(() => {
    const map: Partial<Record<'top' | 'left' | 'right' | 'bottom', { seatIndex: SeatIndex; card: typeof myHand[number] }>> = {};
    if (!vs) return map;
    for (const played of vs.currentTrick) {
      if (played.seatIndex === visualSeats.top) map.top = played;
      else if (played.seatIndex === visualSeats.left) map.left = played;
      else if (played.seatIndex === visualSeats.right) map.right = played;
      else if (played.seatIndex === visualSeats.bottom) map.bottom = played;
    }
    return map;
  }, [vs, visualSeats]);

  const hasActiveDock = Boolean(
    targetBidSeat !== null ||
      (room.status === 'bidding' && activeBidderSeat !== null) ||
      (!isVirtual && room.status === 'tricks' && activeTrickSeat !== null)
  );

  return (
    <div
      className={`table-page ${isVirtual ? 'mode-virtual' : 'mode-physical'} phase-${room.status} ${hasActiveDock ? 'has-dock' : ''}`}
    >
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
            {isVirtual ? '♠ Virtual · ' : ''}
            {room.status === 'lobby'
              ? 'Seating'
              : room.status === 'finished'
                ? `Final · ${room.rounds.length} Rds`
                : `Rd ${room.current_round}`}
          </span>
        </div>

        {/* Clean Single-Line Scoreboard visible ONLY on Mobile Landscape */}
        <div className="landscape-inline-scores tabular">
          {room.mode === 'partners' ? (
            <>
              <span className="lis-team gold">
                <span className="team-gem gold" />
                <span className="lis-score">{scores.A ?? 0}</span>
                <span className="lis-bags">{bags.A ?? 0}b</span>
              </span>
              <span className="lis-sep">vs</span>
              <span className="lis-team ivory">
                <span className="team-gem ivory" />
                <span className="lis-score">{scores.B ?? 0}</span>
                <span className="lis-bags">{bags.B ?? 0}b</span>
              </span>
            </>
          ) : (
            [0, 1, 2, 3].map((s) => (
              <span key={s} className="lis-solo">
                {(room.seats[s]?.name ?? 'P').slice(0, 4)} <strong>{scores[String(s)] ?? 0}</strong>
              </span>
            ))
          )}
        </div>

        <div className="table-hud-right">
          {isVirtual && vs?.lastTrick && (
            <button
              type="button"
              className="btn btn-surface btn-sm"
              onClick={() => setShowLastTrick(true)}
            >
              <History size={14} /> Last
            </button>
          )}
          <button
            type="button"
            className="btn btn-surface btn-sm"
            onClick={() => setShowScorecard(true)}
          >
            <ClipboardList size={15} /> Scores
          </button>
          {onToggleMute && (
            <button
              type="button"
              className="icon-btn landscape-only-mute"
              onClick={onToggleMute}
              aria-label={muted ? 'Unmute Sound' : 'Mute Sound'}
            >
              {muted ? <VolumeX size={15} /> : <Volume2 size={15} />}
            </button>
          )}
          {fullscreenSupported && onToggleFullscreen && (
            <button
              type="button"
              className="icon-btn landscape-only-mute"
              onClick={onToggleFullscreen}
              title={isFullscreen ? 'Exit Fullscreen' : 'Enter Fullscreen'}
              aria-label={isFullscreen ? 'Exit Fullscreen' : 'Enter Fullscreen'}
            >
              {isFullscreen ? <Minimize2 size={15} /> : <Maximize2 size={15} />}
            </button>
          )}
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

        <div className={`felt-arena ${isVirtual && room.status === 'playing' ? 'virtual-playing' : ''}`}>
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
                  {isVirtual ? '♠ Virtual Deck · ' : ''}
                  {room.mode === 'partners'
                    ? '2v2 Partnerships · Across = Partners'
                    : '4-Player Cutthroat'}
                </div>
                <div className="center-headline">{filledSeatsCount} / 4 Players Seated</div>
                <div className="center-sub">
                  {isVirtual
                    ? 'Invite friends via QR code, or add smart AI Bots to play right now!'
                    : 'Tap an open seat around the rail, or share the QR code so friends join on their phones.'}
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

                      {isVirtual && filledSeatsCount < 4 && (
                        <button
                          type="button"
                          className="btn btn-surface btn-sm btn-full"
                          disabled={busy}
                          onClick={() => runAction(() => fillEmptySeatsWithBots(room.code))}
                        >
                          <Bot size={15} /> Fill Open Seats with AI Bots
                        </button>
                      )}

                      {!isVirtual && !isSupabaseConfigured && filledSeatsCount < 4 && (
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
                <div className="center-kicker">
                  Round {room.current_round} · {isVirtual ? 'Virtual Bidding' : 'Bidding'}
                </div>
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

            {/* PHYSICAL MODE: Hand in Progress */}
            {!isVirtual && room.status === 'playing' && (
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

            {/* VIRTUAL MODE: Live 4-Card Trick Arena on the Felt! */}
            {isVirtual && room.status === 'playing' && vs && (
              <div className="virtual-trick-arena">
                <div className="virtual-trick-meta tabular">
                  <span>Trick {vs.trickNumber} / 13</span>
                  <span className={`spades-status-dot ${vs.spadesBroken ? 'broken' : ''}`}>
                    ♠ {vs.spadesBroken ? 'Broken' : 'Not Broken'}
                  </span>
                </div>

                <div className="virtual-trick-cross">
                  {(['top', 'left', 'right', 'bottom'] as const).map((slot) => {
                    const played = trickBySlot[slot];
                    if (!played) {
                      return <div key={slot} className={`vtrick-slot slot-${slot} empty`} />;
                    }
                    const isWinner =
                      vs.trickComplete && vs.trickWinnerSeat === played.seatIndex;
                    return (
                      <div key={slot} className={`vtrick-slot slot-${slot} pop-in`}>
                        <VirtualPlayCard
                          card={played.card}
                          size="table"
                          winner={isWinner}
                        />
                      </div>
                    );
                  })}
                </div>

                <div className="virtual-trick-footer">
                  {vs.trickComplete && vs.trickWinnerSeat !== null ? (
                    <button
                      type="button"
                      className="trick-winner-pill"
                      onClick={() => runAction(() => collectCompletedTrick(room.code))}
                    >
                      🏆 {room.seats[vs.trickWinnerSeat]?.name} takes trick {vs.trickNumber}!
                    </button>
                  ) : (
                    <span className="trick-turn-pill">
                      {vs.turnSeat === mySeatIndex
                        ? 'Your turn — tap a card below'
                        : `Waiting for ${room.seats[vs.turnSeat]?.name}...`}
                    </span>
                  )}
                </div>
              </div>
            )}

            {/* PHYSICAL MODE: Trick Entry */}
            {!isVirtual && room.status === 'tricks' && (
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

      {/* VIRTUAL MODE: Your Interactive Hand Fan (Visible during Bidding & Playing!) */}
      {isVirtual &&
        vs &&
        mySeatIndex !== null &&
        (room.status === 'bidding' || room.status === 'playing') &&
        myHand.length > 0 && (
          <div className="virtual-hand-dock">
            <div className="dock-header">
              <div className="dock-title-group">
                <div className="dock-title" style={{ fontSize: '0.94rem' }}>
                  <span className="dock-suit-emblem">♠</span>
                  <span>Your Hand ({myHand.length})</span>
                </div>

                {mySeatIndex !== null && (room.current_bids[mySeatIndex] || typeof room.current_tricks[mySeatIndex] === 'number') && (
                  <div className="landscape-my-status tabular">
                    {room.current_bids[mySeatIndex] && (
                      <span
                        className={`bid-card-chip ${
                          room.current_bids[mySeatIndex].bid === 0
                            ? room.current_bids[mySeatIndex].blindNil
                              ? 'blind'
                              : 'nil'
                            : ''
                        }`}
                      >
                        {room.current_bids[mySeatIndex].bid === 0
                          ? formatBidLabel(room.current_bids[mySeatIndex])
                          : `Bid ${room.current_bids[mySeatIndex].bid}`}
                      </span>
                    )}
                    {room.status === 'playing' && typeof room.current_tricks[mySeatIndex] === 'number' && (
                      <span className="tricks-chip">Won {room.current_tricks[mySeatIndex]}</span>
                    )}
                  </div>
                )}
              </div>

              {room.status === 'bidding' && !virtualHandRevealed && (
                <button
                  type="button"
                  className="btn btn-gold btn-sm"
                  disabled={busy}
                  onClick={() => {
                    playCardSnap();
                    runAction(() => revealVirtualHand(room.code, mySeatIndex));
                  }}
                >
                  <Eye size={14} /> Flip &amp; Look at Cards
                </button>
              )}

              {isMyVirtualPlayTurn && selectedCardObj && (
                <button
                  type="button"
                  className="btn btn-gold btn-sm pop-in"
                  disabled={busy}
                  onClick={() => handleTapHandCard(selectedCardObj.id)}
                >
                  Play {formatRank(selectedCardObj.rank)}
                  {SUIT_SYMBOL[selectedCardObj.suit]} →
                </button>
              )}

              {isMyVirtualPlayTurn && !selectedCardObj && (
                <span className="hand-turn-hint">Tap card to select · tap again to play</span>
              )}
            </div>

            <div
              className={`virtual-hand-fan ${myHand.length >= 10 ? 'dense' : ''}`}
              style={{ '--hand-count': myHand.length } as React.CSSProperties}
            >
              {myHand.map((card) => {
                const faceDown = room.status === 'bidding' && !virtualHandRevealed;
                const legal =
                  room.status === 'playing'
                    ? isMyVirtualPlayTurn
                      ? legalCardIds.has(card.id)
                      : true
                    : true;
                return (
                  <VirtualPlayCard
                    key={card.id}
                    card={card}
                    size="hand"
                    faceDown={faceDown}
                    legal={legal}
                    selected={selectedCardId === card.id}
                    onClick={
                      isMyVirtualPlayTurn
                        ? () => handleTapHandCard(card.id)
                        : faceDown
                          ? () => {
                              playCardSnap();
                              runAction(() => revealVirtualHand(room.code, mySeatIndex));
                            }
                          : undefined
                    }
                  />
                );
              })}
            </div>
          </div>
        )}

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

          {/* In Virtual Mode, if hand is still face-down, show Blind Nil vs Flip Cards cleanly! */}
          {isVirtual && targetBidSeat === mySeatIndex && !virtualHandRevealed ? (
            <div className="nil-row">
              <button
                type="button"
                className="nil-btn blind-nil"
                disabled={busy}
                onClick={() =>
                  runAction(async () => {
                    await submitBid({
                      roomCode: room.code,
                      seatIndex: targetBidSeat,
                      bid: 0,
                      blindNil: true,
                    });
                  })
                }
              >
                <span>★</span> Bid Blind Nil (+{room.rules.blindNilPoints})
              </button>
              <button
                type="button"
                className="nil-btn nil"
                disabled={busy}
                onClick={() => {
                  playCardSnap();
                  runAction(() => revealVirtualHand(room.code, targetBidSeat));
                }}
              >
                <Eye size={16} /> Look at My Hand First
              </button>
            </div>
          ) : (
            <>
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
                          isHost &&
                          (hostEditingBidSeat !== null || targetBidSeat !== mySeatIndex),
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
                  disabled={
                    busy ||
                    !canBidBlindNil(room, targetBidSeat) ||
                    (isVirtual && targetBidSeat === mySeatIndex && virtualHandRevealed)
                  }
                  title={
                    isVirtual && virtualHandRevealed
                      ? 'Already looked at cards — Blind Nil must be bid face-down'
                      : undefined
                  }
                  onClick={() =>
                    runAction(async () => {
                      await submitBid({
                        roomCode: room.code,
                        seatIndex: targetBidSeat,
                        bid: 0,
                        blindNil: true,
                        isHostOverride:
                          isHost &&
                          (hostEditingBidSeat !== null || targetBidSeat !== mySeatIndex),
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
                        disabledByMin
                          ? `Team minimum bid requires at least ${minFloor}`
                          : undefined
                      }
                      onClick={() =>
                        runAction(async () => {
                          await submitBid({
                            roomCode: room.code,
                            seatIndex: targetBidSeat,
                            bid: num,
                            blindNil: false,
                            isHostOverride:
                              isHost &&
                              (hostEditingBidSeat !== null || targetBidSeat !== mySeatIndex),
                          });
                          setHostEditingBidSeat(null);
                          setProxySeat(null);
                        })
                      }
                    />
                  );
                })}
              </div>
            </>
          )}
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
          {isHost && !room.seats[activeBidderSeat]?.isBot && (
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

      {/* PHYSICAL MODE: Playing-Card Trick Entry Dock */}
      {!isVirtual && room.status === 'tricks' && activeTrickSeat !== null && (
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
              {(room.status === 'bidding' || (!isVirtual && room.status === 'playing')) &&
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
                  <RotateCcw size={13} /> {isVirtual ? 'Redeal Last Round' : 'Undo Last Round'}
                </button>
              )}
              {!isVirtual && room.status === 'playing' && (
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
                seat && !seat.isBot ? (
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

      {/* Last Trick Peek Modal */}
      {showLastTrick && vs?.lastTrick && (
        <div className="modal-backdrop" onClick={() => setShowLastTrick(false)}>
          <div className="modal-card" onClick={(e) => e.stopPropagation()}>
            <div className="modal-header">
              <h2>Previous Trick #{vs.lastTrick.trickNumber}</h2>
              <button className="icon-btn" onClick={() => setShowLastTrick(false)} aria-label="Close">
                <X size={18} />
              </button>
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: 10, justifyItems: 'center' }}>
              {vs.lastTrick.cards.map((p) => (
                <div key={p.card.id} style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 6 }}>
                  <VirtualPlayCard
                    card={p.card}
                    size="table"
                    winner={vs.lastTrick?.winnerSeat === p.seatIndex}
                  />
                  <span style={{ fontSize: '0.75rem', fontWeight: 700, color: 'var(--ivory)' }}>
                    {room.seats[p.seatIndex]?.name}
                  </span>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
