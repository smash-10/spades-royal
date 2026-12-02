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
  Flag,
  History,
  Maximize2,
  MessageCircle,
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
  playChatPop,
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
  evaluateEarlyWinner,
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
import { computeCareerStats, isStatsEligibleRoom, roomHasBot } from '../lib/statsEngine';
import {
  beginTrickEntry,
  claimSeat,
  collectCompletedTrick,
  createRematch,
  endGameEarly,
  fillEmptySeatsWithBots,
  fillSamplePlayers,
  playVirtualCard,
  revealVirtualHand,
  rotateLobbyDealer,
  scoreCurrentRound,
  sendTableMessage,
  startGame,
  submitBid,
  submitTricks,
  undoLastBid,
  undoLastRound,
  vacateSeat,
} from '../lib/store';
import { isSupabaseConfigured } from '../lib/supabaseClient';
import {
  applyOptimisticCardPlay,
  chooseBotBid,
  chooseBotCard,
  formatRank,
  getLegalCards,
  SUIT_SYMBOL,
} from '../lib/virtualDeck';
import type { Profile, Room, RoundEvent, SeatIndex, TableQuickMessage } from '../types/spades';
import { AvatarBadge } from './AvatarBadge';
import { CenterTrickFan, MiniCardFan, PlayingCardNumButton } from './CardProps';
import { CelebrationBurst } from './CelebrationBurst';
import { QrInviteModal } from './QrInviteModal';
import { QuickChatPicker, TableSpeechBubble } from './QuickChat';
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
  onOptimisticRoom?: (room: Room) => void;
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

const DOUBLE_TAP_WINDOW_MS = 480;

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
  onOptimisticRoom,
  onExitTable,
  onOpenRoomCode,
  onSwitchLocalProfile,
}: TableViewProps) {
  const [showQr, setShowQr] = useState(false);
  const [showScorecard, setShowScorecard] = useState(false);
  const [showLastTrick, setShowLastTrick] = useState(false);
  const [showQuickChat, setShowQuickChat] = useState(false);
  const [showEndEarlyConfirm, setShowEndEarlyConfirm] = useState(false);
  const [activeChatMsg, setActiveChatMsg] = useState<TableQuickMessage | null>(null);
  const [pendingNilConfirm, setPendingNilConfirm] = useState<{
    seatIndex: SeatIndex;
    blindNil: boolean;
    isEdit: boolean;
  } | null>(null);
  const [proxySeat, setProxySeat] = useState<SeatIndex | null>(null);
  const [hostEditingBidSeat, setHostEditingBidSeat] = useState<SeatIndex | null>(null);
  const [selectedCardId, setSelectedCardId] = useState<string | null>(null);
  const [queuedCardId, setQueuedCardId] = useState<string | null>(null);
  const [queueNotice, setQueueNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [banners, setBanners] = useState<ActiveBanner[]>([]);
  const [burst, setBurst] = useState<{ key: string; intensity: 'normal' | 'victory' } | null>(null);
  const [trickSweeping, setTrickSweeping] = useState(false);

  const lastTapRef = useRef<{ cardId: string; ts: number } | null>(null);
  const lastShownMsgIdRef = useRef<string | null>(room.last_message?.id ?? null);
  const chatTimerRef = useRef<number | null>(null);
  const bannerTimerRef = useRef<number | null>(null);
  const burstTimerRef = useRef<number | null>(null);
  const botBidKeyRef = useRef<string | null>(null);
  const prevRoundCountRef = useRef<number>(room.rounds.length);
  const prevBidCountRef = useRef<number>(Object.keys(room.current_bids).length);
  const prevStatusRef = useRef<string>(room.status);
  const prevTrickLenRef = useRef<number>(room.virtual_state?.currentTrick.length ?? 0);
  const prevSpadesBrokenRef = useRef<boolean>(room.virtual_state?.spadesBroken ?? false);

  // Display incoming live table messages for exactly 4 seconds with a pop chime
  useEffect(() => {
    const msg = room.last_message;
    if (!msg) return;
    if (msg.id === lastShownMsgIdRef.current) return;
    lastShownMsgIdRef.current = msg.id;

    // Skip stale messages older than 12s (e.g. if rejoining a room later)
    if (Date.now() - msg.sentAt > 12000) return;

    playChatPop();
    setActiveChatMsg(msg);
    if (chatTimerRef.current) window.clearTimeout(chatTimerRef.current);
    chatTimerRef.current = window.setTimeout(() => {
      setActiveChatMsg(null);
    }, 4000);
  }, [room.last_message]);

  useEffect(() => {
    return () => {
      if (chatTimerRef.current) window.clearTimeout(chatTimerRef.current);
      if (bannerTimerRef.current) window.clearTimeout(bannerTimerRef.current);
      if (burstTimerRef.current) window.clearTimeout(burstTimerRef.current);
    };
  }, []);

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
    return new Set(getLegalCards(myHand, vs.currentTrick, vs.spadesBroken).map((c) => c.id));
  }, [isMyVirtualPlayTurn, vs, myHand]);

  // Clear preview selection on turn/trick change; clear auto-queue on round/status change or if card no longer in hand
  useEffect(() => {
    setSelectedCardId(null);
  }, [vs?.trickNumber, vs?.turnSeat, room.status, room.current_round]);

  useEffect(() => {
    if (room.status !== 'playing') {
      setQueuedCardId(null);
      return;
    }
    if (queuedCardId && !myHand.some((c) => c.id === queuedCardId)) {
      setQueuedCardId(null);
    }
  }, [room.status, room.current_round, myHand, queuedCardId]);

  // AUTO-PLAY EFFECT: When your turn arrives and you double-tapped a card to queue it!
  useEffect(() => {
    if (!isMyVirtualPlayTurn || !queuedCardId || busy || mySeatIndex === null) return;

    if (!legalCardIds.has(queuedCardId)) {
      // Led suit made queued card illegal — cancel safely and inform player
      setQueuedCardId(null);
      setQueueNotice("Auto-play cancelled (must follow suit)");
      const t = window.setTimeout(() => setQueueNotice(null), 2600);
      return () => window.clearTimeout(t);
    }

    const cardToPlay = queuedCardId;
    const timer = window.setTimeout(() => {
      setQueuedCardId(null);
      setSelectedCardId(null);
      const optimistic = applyOptimisticCardPlay(room, mySeatIndex, cardToPlay);
      if (optimistic && onOptimisticRoom) {
        playCardSnap();
        onOptimisticRoom(optimistic);
      }
      playVirtualCard({
        roomCode: room.code,
        seatIndex: mySeatIndex,
        cardId: cardToPlay,
      }).catch((err) => {
        setError(err instanceof Error ? err.message : 'Auto-play failed.');
      });
    }, 200);

    return () => window.clearTimeout(timer);
  }, [isMyVirtualPlayTurn, queuedCardId, busy, mySeatIndex, legalCardIds, room, onOptimisticRoom]);

  // Sound effects, banners, and celebration bursts
  useEffect(() => {
    const bidCount = Object.keys(room.current_bids).length;
    if (bidCount > prevBidCountRef.current && room.status === 'bidding') {
      playChipSound();
    } else if (prevStatusRef.current === 'bidding' && room.status === 'playing') {
      playDealChime();
    }
    prevBidCountRef.current = bidCount;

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
        if (bannerTimerRef.current) window.clearTimeout(bannerTimerRef.current);
        bannerTimerRef.current = window.setTimeout(() => {
          setBanners([]);
        }, 4000);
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
        if (burstTimerRef.current) window.clearTimeout(burstTimerRef.current);
        burstTimerRef.current = window.setTimeout(() => setBurst(null), 4000);
      } else if (hasBigWin) {
        playNilMade();
        setBurst({ key: `nil-${Date.now()}`, intensity: 'normal' });
        if (burstTimerRef.current) window.clearTimeout(burstTimerRef.current);
        burstTimerRef.current = window.setTimeout(() => setBurst(null), 4000);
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
        if (bannerTimerRef.current) window.clearTimeout(bannerTimerRef.current);
        bannerTimerRef.current = window.setTimeout(() => {
          setBanners([]);
        }, 4000);
      }
    }

    prevRoundCountRef.current = room.rounds.length;
    prevStatusRef.current = room.status;
  }, [room.rounds, room.current_bids, room.status, isVirtual, vs?.currentTrick.length, vs?.spadesBroken]);

  useEffect(() => {
    setHostEditingBidSeat(null);
    setPendingNilConfirm(null);
    botBidKeyRef.current = null;
    if (room.status !== 'tricks') {
      setProxySeat(null);
    }
  }, [room.status, room.current_round]);

  const [wakeTick, setWakeTick] = useState(0);

  // Immediately recover UI responsiveness and re-arm virtual timers after phone lock/unlock
  useEffect(() => {
    const onWake = () => {
      if (document.visibilityState === 'visible') {
        setBusy(false);
        botBidKeyRef.current = null;
        setWakeTick((n) => n + 1);
      }
    };
    document.addEventListener('visibilitychange', onWake);
    window.addEventListener('focus', onWake);
    window.addEventListener('pageshow', onWake);
    return () => {
      document.removeEventListener('visibilitychange', onWake);
      window.removeEventListener('focus', onWake);
      window.removeEventListener('pageshow', onWake);
    };
  }, []);

  // Virtual Mode: Slide all 4 cards toward the winning player's side of the table once trick completes
  useEffect(() => {
    if (!isVirtual || room.status !== 'playing' || !vs?.trickComplete || vs.trickWinnerSeat === null) {
      setTrickSweeping(false);
      return;
    }
    const timer = window.setTimeout(() => {
      setTrickSweeping(true);
    }, 580);
    return () => window.clearTimeout(timer);
  }, [isVirtual, room.status, vs?.trickComplete, vs?.trickNumber, vs?.trickWinnerSeat]);

  // Virtual Mode: Bot AI & Trick Sweep Automation (strictly honors clockwise turn order!)
  useEffect(() => {
    if (!isVirtual || !vs) return;

    // 1. Trick sweep: Host collects at 1.3s (right after the 4-card slide finishes); backup at 3.0s if host phone sleeps!
    if (room.status === 'playing' && vs.trickComplete) {
      if (!isHost && mySeatIndex === null) return;
      const delay = isHost ? 1300 : 3000;
      const timer = window.setTimeout(() => {
        collectCompletedTrick(room.code).catch(() => {});
      }, delay);
      return () => window.clearTimeout(timer);
    }

    if (!isHost) return;

    // 2. Bot bidding turn — ONLY when it is strictly this bot's turn in clockwise rotation!
    if (room.status === 'bidding' && activeBidderSeat !== null) {
      const seat = room.seats[activeBidderSeat];
      const alreadyBid = Boolean(room.current_bids[activeBidderSeat]);
      const turnKey = `${room.code}:${room.current_round}:${activeBidderSeat}`;

      if (seat?.isBot && !alreadyBid && botBidKeyRef.current !== turnKey) {
        const hand = vs.hands[activeBidderSeat] ?? [];
        const seatToBid = activeBidderSeat;
        const roundToBid = room.current_round;
        const timer = window.setTimeout(() => {
          botBidKeyRef.current = turnKey;
          const decision = chooseBotBid(hand, room, seatToBid);
          submitBid({
            roomCode: room.code,
            seatIndex: seatToBid,
            bid: decision.bid,
            blindNil: decision.blindNil,
            expectedRound: roundToBid,
          }).catch(() => {
            if (botBidKeyRef.current === turnKey) {
              botBidKeyRef.current = null;
            }
          });
        }, 900);
        return () => window.clearTimeout(timer);
      }
    }

    // 3. Bot card play turn (brisk 520ms cadence + instant optimistic render for smooth flow)
    if (room.status === 'playing' && !vs.trickComplete) {
      const seat = room.seats[vs.turnSeat];
      if (seat?.isBot) {
        const hand = vs.hands[vs.turnSeat] ?? [];
        const botSeat = vs.turnSeat;
        if (hand.length > 0) {
          const timer = window.setTimeout(() => {
            const card = chooseBotCard(hand, vs, room, botSeat);
            if (card) {
              const optimistic = applyOptimisticCardPlay(room, botSeat, card.id);
              if (optimistic && onOptimisticRoom) {
                onOptimisticRoom(optimistic);
              }
              playVirtualCard({
                roomCode: room.code,
                seatIndex: botSeat,
                cardId: card.id,
              }).catch(() => {});
            }
          }, 520);
          return () => window.clearTimeout(timer);
        }
      }
    }
  }, [isVirtual, isHost, mySeatIndex, room, vs, activeBidderSeat, wakeTick, onOptimisticRoom]);

  const runAction = async (fn: () => Promise<unknown>) => {
    setError(null);
    setBusy(true);
    let settled = false;
    const safetyTimer = window.setTimeout(() => {
      if (!settled) setBusy(false);
    }, 10000);
    try {
      await fn();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Action failed.');
    } finally {
      settled = true;
      window.clearTimeout(safetyTimer);
      setBusy(false);
    }
  };

  const playCardFast = (cardId: string) => {
    if (mySeatIndex === null) return;
    setSelectedCardId(null);
    setQueuedCardId(null);
    const optimistic = applyOptimisticCardPlay(room, mySeatIndex, cardId);
    if (optimistic && onOptimisticRoom) {
      onOptimisticRoom(optimistic);
    }
    runAction(() =>
      playVirtualCard({
        roomCode: room.code,
        seatIndex: mySeatIndex,
        cardId,
      })
    );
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

  /**
   * Swipe Up on a card: immediately plays if it's your turn (and legal),
   * or immediately queues it for AUTO play when your turn arrives!
   */
  const handleSwipeUpHandCard = (cardId: string) => {
    if (mySeatIndex === null || busy || room.status !== 'playing') return;

    if (isMyVirtualPlayTurn) {
      if (!legalCardIds.has(cardId)) return;
      playCardFast(cardId);
      return;
    }

    if (queuedCardId === cardId) {
      playSoftTap();
      setQueuedCardId(null);
      setSelectedCardId(null);
    } else {
      playChipSound();
      setQueuedCardId(cardId);
      setSelectedCardId(null);
    }
  };

  /**
   * Strict Double-Tap to Play (on your turn) + Double-Tap to Queue Auto-Play (before your turn)!
   */
  const handleTapHandCard = (cardId: string) => {
    if (mySeatIndex === null || busy || room.status !== 'playing') return;

    const now = Date.now();
    const prev = lastTapRef.current;
    const isDoubleTap = Boolean(prev && prev.cardId === cardId && now - prev.ts <= DOUBLE_TAP_WINDOW_MS);
    lastTapRef.current = isDoubleTap ? null : { cardId, ts: now };

    if (isMyVirtualPlayTurn) {
      if (!legalCardIds.has(cardId)) return;

      if (isDoubleTap) {
        playCardFast(cardId);
      } else {
        playSoftTap();
        setSelectedCardId(cardId);
      }
      return;
    }

    if (queuedCardId === cardId) {
      playSoftTap();
      setQueuedCardId(null);
      setSelectedCardId(null);
      return;
    }

    if (isDoubleTap) {
      playChipSound();
      setQueuedCardId(cardId);
      setSelectedCardId(null);
    } else {
      playSoftTap();
      setSelectedCardId(cardId);
    }
  };

  const formatWonBidPill = (seatIdx: SeatIndex): string => {
    const won = room.current_tricks[seatIdx] ?? 0;
    const bid = room.current_bids[seatIdx];
    if (!bid) return `${won}/—`;
    const bidLabel = bid.bid === 0 ? (bid.blindNil ? 'BN' : 'Nil') : String(bid.bid);
    return `${won}/${bidLabel}`;
  };

  const trickBySlot = useMemo(() => {
    const map: Partial<
      Record<'top' | 'left' | 'right' | 'bottom', { seatIndex: SeatIndex; card: (typeof myHand)[number] }>
    > = {};
    if (!vs) return map;
    for (const played of vs.currentTrick) {
      if (played.seatIndex === visualSeats.top) map.top = played;
      else if (played.seatIndex === visualSeats.left) map.left = played;
      else if (played.seatIndex === visualSeats.right) map.right = played;
      else if (played.seatIndex === visualSeats.bottom) map.bottom = played;
    }
    return map;
  }, [vs, visualSeats]);

  const myTeamKey = mySeatIndex !== null ? getTeamForSeat(mySeatIndex) : 'A';
  const oppTeamKey = myTeamKey === 'A' ? 'B' : 'A';
  const queuedCardObj = myHand.find((c) => c.id === queuedCardId) ?? null;

  const activeChatSlot: 'top' | 'left' | 'right' | 'bottom' | null = useMemo(() => {
    if (!activeChatMsg) return null;
    if (activeChatMsg.seatIndex === visualSeats.top) return 'top';
    if (activeChatMsg.seatIndex === visualSeats.left) return 'left';
    if (activeChatMsg.seatIndex === visualSeats.right) return 'right';
    return 'bottom';
  }, [activeChatMsg, visualSeats]);

  const handleSendQuickMessage = (text: string, emoji: string, isEmojiOnly = false) => {
    setShowQuickChat(false);
    const seatIdx = mySeatIndex ?? 0;
    sendTableMessage({
      roomCode: room.code,
      seatIndex: seatIdx,
      profile: currentProfile,
      text,
      emoji,
      isEmojiOnly,
    }).catch(() => {});
  };

  const canEndGameEarly = isHost && room.status !== 'lobby' && room.status !== 'finished';

  const renderEndEarlyModal = () => {
    if (!showEndEarlyConfirm) return null;
    const previewWinner = evaluateEarlyWinner(room, scores);
    const isTie = previewWinner.key === 'TIE';

    return (
      <div className="modal-backdrop" onClick={() => setShowEndEarlyConfirm(false)}>
        <div
          className="modal-card"
          style={{ maxWidth: 420, textAlign: 'center' }}
          onClick={(e) => e.stopPropagation()}
        >
          <div className="modal-header" style={{ justifyContent: 'center', marginBottom: 10 }}>
            <h2 style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <Flag size={18} /> End Game Early?
            </h2>
          </div>

          <div
            className="tabular"
            style={{
              padding: '10px 12px',
              borderRadius: 12,
              background: 'rgba(0,0,0,0.32)',
              border: '1px solid var(--border-subtle)',
              marginBottom: 14,
              fontSize: '0.9rem',
              fontWeight: 700,
              color: 'var(--ivory)',
            }}
          >
            {room.mode === 'partners'
              ? `${room.team_names.A}: ${scores.A ?? 0}  vs  ${room.team_names.B}: ${scores.B ?? 0}`
              : [0, 1, 2, 3]
                  .map((s) => `${room.seats[s]?.name ?? 'P'}: ${scores[String(s)] ?? 0}`)
                  .join(' · ')}
          </div>

          <p style={{ margin: '0 0 18px', fontSize: '0.94rem', color: 'var(--text-secondary)', lineHeight: 1.5 }}>
            {roomHasBot(room) ? (
              isTie ? (
                <>
                  Scores are currently <strong style={{ color: 'var(--warning)' }}>tied</strong>. Because this table involves a bot, it{' '}
                  <strong>won&apos;t count toward stats</strong>.
                </>
              ) : (
                <>
                  <strong style={{ color: 'var(--gold-light)' }}>{previewWinner.label}</strong> will finish ahead on score. Because this table involves a bot, it{' '}
                  <strong>won&apos;t count toward stats</strong>.
                </>
              )
            ) : isTie ? (
              <>
                Scores are currently <strong style={{ color: 'var(--warning)' }}>tied</strong>. Ending now will save this as a{' '}
                <strong>Tie Game</strong> (no wins or losses recorded).
              </>
            ) : (
              <>
                <strong style={{ color: 'var(--gold-light)' }}>{previewWinner.label}</strong> will win with the current score, and this game{' '}
                <strong>will count toward Career Stats &amp; Tonight&apos;s Session</strong>.
              </>
            )}
          </p>

          <div style={{ display: 'flex', gap: 10 }}>
            <button
              type="button"
              className="btn btn-surface btn-full"
              onClick={() => setShowEndEarlyConfirm(false)}
            >
              Keep Playing
            </button>
            <button
              type="button"
              className="btn btn-danger btn-full"
              disabled={busy}
              onClick={() => {
                setShowEndEarlyConfirm(false);
                runAction(() => endGameEarly(room.code));
              }}
            >
              End &amp; Save Stats
            </button>
          </div>
        </div>
      </div>
    );
  };

  // ==========================================
  // DEDICATED SPADES PLUS FULL-BLEED VIRTUAL PLAY TABLE
  // (Directly inspired by classic Spades Plus layout!)
  // ==========================================
  if (isVirtual && room.status === 'playing' && vs) {
    const trickWinnerSlot: 'top' | 'left' | 'right' | 'bottom' | null =
      vs.trickComplete && vs.trickWinnerSeat !== null
        ? visualSeats.top === vs.trickWinnerSeat
          ? 'top'
          : visualSeats.left === vs.trickWinnerSeat
            ? 'left'
            : visualSeats.right === vs.trickWinnerSeat
              ? 'right'
              : 'bottom'
        : null;

    const renderSpAvatar = (seatIdx: SeatIndex, pos: 'top' | 'left' | 'right') => {
      const seat = room.seats[seatIdx];
      if (!seat) return null;
      const isTurn = !vs.trickComplete && vs.turnSeat === seatIdx;
      const isTrickWinner = vs.trickComplete && vs.trickWinnerSeat === seatIdx;
      const isSpeaking = activeChatMsg?.seatIndex === seatIdx;
      const isDealer = room.dealer_seat === seatIdx;
      const team = getTeamForSeat(seatIdx);
      const isMyTeam = room.mode === 'partners' ? team === myTeamKey : false;

      return (
        <div
          className={`sp-player sp-player-${pos} ${isTurn ? 'active-turn' : ''} ${isTrickWinner ? 'trick-winner' : ''} ${isSpeaking ? 'speaking' : ''}`}
        >
          <div className={`sp-avatar-ring ${isMyTeam ? 'team-mine' : 'team-opp'} ${isTurn ? 'turn-glow' : ''} ${isSpeaking ? 'speak-glow' : ''}`}>
            <AvatarBadge avatarId={seat.avatar} size="md" />
            {isDealer && <span className="sp-dealer-puck">D</span>}
          </div>
          <div className={`sp-won-bid-pill tabular ${isMyTeam ? 'team-mine' : 'team-opp'}`}>
            {formatWonBidPill(seatIdx)}
          </div>
          <div className="sp-player-name">{seat.name}</div>
        </div>
      );
    };

    const mySeat = mySeatIndex !== null ? room.seats[mySeatIndex] : null;
    const isMyDealer = mySeatIndex !== null && room.dealer_seat === mySeatIndex;
    const isMyTrickWinner = Boolean(
      mySeatIndex !== null && vs.trickComplete && vs.trickWinnerSeat === mySeatIndex
    );

    return (
      <div className="sp-table-shell">
        <CelebrationBurst activeKey={burst?.key ?? null} intensity={burst?.intensity} />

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

        {/* Top Wood Rail & Floating Controls + Partner Seat + Score Plaque */}
        <div className="sp-top-bar">
          <div className="sp-top-left">
            <button type="button" className="sp-ctrl-btn" onClick={onExitTable} title="Back to Lobby">
              <ArrowLeft size={16} />
              <span className="sp-btn-label">Lobby</span>
            </button>
            <button
              type="button"
              className="sp-ctrl-btn gold"
              onClick={() => setShowQr(true)}
              title="Room Code & QR"
            >
              <QrCode size={15} />
              <span className="sp-code-txt">{room.code}</span>
            </button>
          </div>

          <div className="sp-top-center">{renderSpAvatar(visualSeats.top, 'top')}</div>

          <div className="sp-top-right">
            <button
              type="button"
              className="sp-ctrl-icon chat-btn"
              onClick={() => setShowQuickChat((v) => !v)}
              title="Send Quick Table Message"
              aria-label="Send Quick Table Message"
            >
              <MessageCircle size={17} />
            </button>

            {vs.lastTrick && (
              <button
                type="button"
                className="sp-ctrl-icon"
                onClick={() => setShowLastTrick(true)}
                title="Previous Trick"
                aria-label="Previous Trick"
              >
                <History size={16} />
              </button>
            )}

            <button
              type="button"
              className="sp-ctrl-icon"
              onClick={() => setShowScorecard(true)}
              title="Full Scorecard"
              aria-label="Full Scorecard"
            >
              <ClipboardList size={16} />
            </button>

            {onToggleMute && (
              <button
                type="button"
                className="sp-ctrl-icon"
                onClick={onToggleMute}
                aria-label={muted ? 'Unmute' : 'Mute'}
              >
                {muted ? <VolumeX size={16} /> : <Volume2 size={16} />}
              </button>
            )}

            {fullscreenSupported && onToggleFullscreen && (
              <button
                type="button"
                className="sp-ctrl-icon"
                onClick={onToggleFullscreen}
                aria-label={isFullscreen ? 'Exit Fullscreen' : 'Enter Fullscreen'}
              >
                {isFullscreen ? <Minimize2 size={16} /> : <Maximize2 size={16} />}
              </button>
            )}
          </div>
        </div>

        {/* Main Lush Emerald Felt Play Surface */}
        <div className="sp-table-rail">
          <div className="sp-felt">
            <div className="sp-goal-plaque tabular">
              <span>Goal: {room.rules.targetScore}</span>
              <span>·</span>
              <span>Trick {vs.trickNumber}/13</span>
              <span>·</span>
              <span className={vs.spadesBroken ? 'sp-broken-on' : ''}>
                ♠ {vs.spadesBroken ? 'Broken' : 'Unbroken'}
              </span>
            </div>

            {/* Larger, Lower On-Table Score & Bags Plaque with explicit team player names */}
            <button
              type="button"
              className="sp-felt-score-bags tabular"
              onClick={() => setShowScorecard(true)}
              title="Tap for full Scorecard"
            >
              {room.mode === 'partners' ? (
                <>
                  <div className="sp-fsb-team mine">
                    <span className="sp-fsb-names">
                      {(() => {
                        const sA = myTeamKey === 'A' ? [room.seats[0], room.seats[2]] : [room.seats[1], room.seats[3]];
                        const names = sA.map((s) => s?.name?.split(' ')[0]).filter(Boolean);
                        return names.length === 2 ? `${names[0]} & ${names[1]}` : room.team_names[myTeamKey];
                      })()}
                    </span>
                    <div className="sp-fsb-row">
                      <span className="sp-fsb-pts">{scores[myTeamKey] ?? 0}</span>
                      <span
                        className={`sp-fsb-bags ${
                          room.rules.bagPenaltyThreshold > 0 &&
                          (bags[myTeamKey] ?? 0) >= room.rules.bagPenaltyThreshold - 2
                            ? 'warn'
                            : ''
                        }`}
                      >
                        💰 {bags[myTeamKey] ?? 0}
                        {room.rules.bagPenaltyThreshold > 0 ? `/${room.rules.bagPenaltyThreshold}` : ''}
                      </span>
                    </div>
                  </div>
                  <div className="sp-fsb-divider" />
                  <div className="sp-fsb-team opp">
                    <span className="sp-fsb-names">
                      {(() => {
                        const sB = oppTeamKey === 'A' ? [room.seats[0], room.seats[2]] : [room.seats[1], room.seats[3]];
                        const names = sB.map((s) => s?.name?.split(' ')[0]).filter(Boolean);
                        return names.length === 2 ? `${names[0]} & ${names[1]}` : room.team_names[oppTeamKey];
                      })()}
                    </span>
                    <div className="sp-fsb-row">
                      <span className="sp-fsb-pts">{scores[oppTeamKey] ?? 0}</span>
                      <span
                        className={`sp-fsb-bags ${
                          room.rules.bagPenaltyThreshold > 0 &&
                          (bags[oppTeamKey] ?? 0) >= room.rules.bagPenaltyThreshold - 2
                            ? 'warn'
                            : ''
                        }`}
                      >
                        💰 {bags[oppTeamKey] ?? 0}
                        {room.rules.bagPenaltyThreshold > 0 ? `/${room.rules.bagPenaltyThreshold}` : ''}
                      </span>
                    </div>
                  </div>
                </>
              ) : (
                <div className="sp-fsb-solo">
                  <span className="sp-fsb-pts">{scores[String(mySeatIndex ?? 0)] ?? 0} pts</span>
                  <span className="sp-fsb-bags">💰 {bags[String(mySeatIndex ?? 0)] ?? 0} bags</span>
                </div>
              )}
            </button>

            {error && <div className="sp-floating-error">{error}</div>}
            {queueNotice && <div className="sp-floating-notice">{queueNotice}</div>}

            {/* Live Seat-Anchored Speech Bubble (Auto-dismisses after 4 seconds!) */}
            {activeChatMsg && activeChatSlot && (
              <TableSpeechBubble message={activeChatMsg} slot={activeChatSlot} />
            )}

            {/* Left & Right Opponents */}
            {renderSpAvatar(visualSeats.left, 'left')}
            {renderSpAvatar(visualSeats.right, 'right')}

            {/* Center Played Cards Cluster */}
            <div className="sp-center-stage">
              <div
                className={`sp-played-cluster ${trickSweeping && trickWinnerSlot ? `sweeping sweep-to-${trickWinnerSlot}` : ''}`}
                onClick={vs.trickComplete ? () => runAction(() => collectCompletedTrick(room.code)) : undefined}
              >
                {(['left', 'top', 'right', 'bottom'] as const).map((slot) => {
                  const played = trickBySlot[slot];
                  if (!played) return null;
                  const isWinner = vs.trickComplete && vs.trickWinnerSeat === played.seatIndex;
                  return (
                    <div key={played.card.id} className={`sp-played-card sp-slot-${slot} card-land`}>
                      <VirtualPlayCard card={played.card} size="table" winner={isWinner} />
                    </div>
                  );
                })}
              </div>

              {queuedCardObj && !vs.trickComplete && (
                <div className="sp-status-chip-wrap">
                  <button
                    type="button"
                    className="sp-turn-prompt queued"
                    onClick={() => setQueuedCardId(null)}
                  >
                    AUTO: {formatRank(queuedCardObj.rank)}
                    {SUIT_SYMBOL[queuedCardObj.suit]} · tap to cancel
                  </button>
                </div>
              )}
            </div>

            {/* Bottom Full-Width Giant Fanned Hand directly over the felt edge! */}
            {mySeatIndex !== null && myHand.length > 0 && (
              <div className="sp-hand-area">
                <div
                  className="sp-hand-fan"
                  style={{ '--card-count': myHand.length } as React.CSSProperties}
                >
                  {myHand.map((card, idx) => {
                    const legal = isMyVirtualPlayTurn ? legalCardIds.has(card.id) : true;
                    const mid = (myHand.length - 1) / 2;
                    const norm = mid > 0 ? (idx - mid) / mid : 0;
                    const rot = (norm * 5.5).toFixed(2);
                    const arcY = Math.round(Math.abs(norm) * Math.abs(norm) * 14);

                    return (
                      <VirtualPlayCard
                        key={card.id}
                        card={card}
                        size="hand"
                        legal={legal}
                        selected={selectedCardId === card.id}
                        queued={queuedCardId === card.id}
                        style={
                          {
                            '--fan-rot': `${rot}deg`,
                            '--fan-y': `${arcY}px`,
                          } as React.CSSProperties
                        }
                        onClick={() => handleTapHandCard(card.id)}
                        onSwipeUp={() => handleSwipeUpHandCard(card.id)}
                      />
                    );
                  })}
                </div>
              </div>
            )}

            {/* Bottom-Center Self Badge (Animated Beacon on Your Turn!) */}
            {mySeat && mySeatIndex !== null && (
              <div
                className={`sp-me-anchor ${isMyVirtualPlayTurn ? 'active-turn' : ''} ${isMyTrickWinner ? 'trick-winner' : ''}`}
              >
                {isMyDealer && <span className="sp-me-dealer">D</span>}
                <div className="sp-won-bid-pill team-mine tabular">{formatWonBidPill(mySeatIndex)}</div>
                <div className={`sp-me-ring ${isMyVirtualPlayTurn ? 'turn-glow' : ''} ${activeChatMsg?.seatIndex === mySeatIndex ? 'speak-glow' : ''}`}>
                  <AvatarBadge avatarId={mySeat.avatar} size="sm" />
                </div>
                <span className="sp-me-name">{mySeat.name}</span>
              </div>
            )}
          </div>
        </div>

        {renderEndEarlyModal()}
        {showQuickChat && (
          <QuickChatPicker
            onSendMessage={handleSendQuickMessage}
            onClose={() => setShowQuickChat(false)}
          />
        )}
        {showQr && <QrInviteModal roomCode={room.code} onClose={() => setShowQr(false)} />}
        {showScorecard && (
          <ScorecardModal
            room={room}
            canEndEarly={canEndGameEarly}
            onRequestEndEarly={() => setShowEndEarlyConfirm(true)}
            onClose={() => setShowScorecard(false)}
          />
        )}

        {showLastTrick && vs.lastTrick && (
          <div className="modal-backdrop" onClick={() => setShowLastTrick(false)}>
            <div className="modal-card" onClick={(e) => e.stopPropagation()}>
              <div className="modal-header">
                <h2>Previous Trick #{vs.lastTrick.trickNumber}</h2>
                <button className="icon-btn" onClick={() => setShowLastTrick(false)} aria-label="Close">
                  <X size={18} />
                </button>
              </div>
              <div
                style={{
                  display: 'grid',
                  gridTemplateColumns: 'repeat(4, 1fr)',
                  gap: 10,
                  justifyItems: 'center',
                }}
              >
                {vs.lastTrick.cards.map((p) => (
                  <div
                    key={p.card.id}
                    style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 6 }}
                  >
                    <VirtualPlayCard
                      card={p.card}
                      size="table"
                      winner={vs.lastTrick?.winnerSeat === p.seatIndex}
                    />
                    <span style={{ fontSize: '0.84rem', fontWeight: 700, color: 'var(--ivory)' }}>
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

  // ==========================================
  // STANDARD TABLE VIEW (Lobby, Bidding, Physical Mode, Finished)
  // ==========================================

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
            <UserPlus size={20} />
          </span>
          <div className="empty-seat-title">Take Seat</div>
          <div className="empty-seat-team">
            {room.mode === 'partners'
              ? team === 'A'
                ? 'N/S Team'
                : 'E/W Team'
              : SEAT_LABELS[seatIdx]}
          </div>
        </button>
      );
    }

    const roleHint = isActiveTurn
      ? 'BIDDING'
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

        <div className="landscape-inline-scores tabular">
          {room.mode === 'partners' ? (
            <>
              <span className="lis-team gold">
                <span className="team-gem gold" />
                <span className="lis-names">
                  {[room.seats[0]?.name?.split(' ')[0], room.seats[2]?.name?.split(' ')[0]]
                    .filter(Boolean)
                    .join(' & ') || 'Team A'}
                </span>
                <span className="lis-score">{scores.A ?? 0}</span>
                <span className="lis-bags">{bags.A ?? 0}b</span>
              </span>
              <span className="lis-sep">vs</span>
              <span className="lis-team ivory">
                <span className="team-gem ivory" />
                <span className="lis-names">
                  {[room.seats[1]?.name?.split(' ')[0], room.seats[3]?.name?.split(' ')[0]]
                    .filter(Boolean)
                    .join(' & ') || 'Team B'}
                </span>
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
          <button
            type="button"
            className="btn btn-surface btn-sm"
            onClick={() => setShowQuickChat((v) => !v)}
            title="Send Quick Table Message"
          >
            <MessageCircle size={15} /> Chat
          </button>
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
            const teamSeats =
              teamKey === 'A'
                ? [room.seats[0], room.seats[2]].filter(Boolean)
                : [room.seats[1], room.seats[3]].filter(Boolean);

            return (
              <div
                key={teamKey}
                className={`score-plaque ${teamKey === 'A' ? 'team-a' : 'team-b'} ${isLeading ? 'leading' : ''}`}
              >
                <div className="score-plaque-top">
                  <span className="score-plaque-name">
                    <span className="team-mini-avatars">
                      {teamSeats.map((s) => (
                        <AvatarBadge key={s!.profileId} avatarId={s!.avatar} size="xs" />
                      ))}
                    </span>
                    <span className="team-names-text">{room.team_names[teamKey]}</span>
                  </span>
                  <span className="score-plaque-value">{score}</span>
                </div>
                <div className="score-plaque-meta">
                  <span>{teamKey === 'A' ? 'N / S Team' : 'E / W Team'} · Goal {room.rules.targetScore}</span>
                  <span className={`bags-pill ${bagWarn ? 'warn' : ''}`}>
                    💰 {teamBags}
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

      {/* Padded Mahogany & Leather Arena */}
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

          {activeChatMsg && activeChatSlot && (
            <TableSpeechBubble message={activeChatMsg} slot={activeChatSlot} />
          )}

          {renderSeatPod(visualSeats.top, 'top')}
          {renderSeatPod(visualSeats.left, 'left')}
          {renderSeatPod(visualSeats.right, 'right')}
          {renderSeatPod(visualSeats.bottom, 'bottom')}

          <div className="table-center-stage">
            {room.status === 'lobby' && (
              <div className="center-pill-card">
                <div className="center-kicker">
                  {isVirtual ? '♠ Virtual · ' : ''}
                  {room.mode === 'partners' ? '2v2 · Partners Sit Across' : 'Cutthroat Solo'}
                </div>
                <div className="center-headline">{filledSeatsCount} / 4 Seated</div>
                <div className="center-sub">
                  {isVirtual
                    ? 'Invite friends or drop in AI bots.'
                    : 'Tap a seat or share the QR code.'}
                </div>

                <div style={{ display: 'flex', flexDirection: 'column', gap: 8, marginTop: 12 }}>
                  <button
                    type="button"
                    className="btn btn-ivory btn-sm btn-full"
                    onClick={() => setShowQr(true)}
                  >
                    <QrCode size={15} /> QR &amp; Code ({room.code})
                  </button>

                  {isHost && (
                    <>
                      <button
                        type="button"
                        className="btn btn-surface btn-sm btn-full"
                        disabled={busy}
                        onClick={() => runAction(() => rotateLobbyDealer(room.code))}
                      >
                        <Dices size={15} /> Dealer:{' '}
                        {room.seats[room.dealer_seat]?.name ?? SEAT_LABELS[room.dealer_seat]}
                      </button>

                      {isVirtual && filledSeatsCount < 4 && (
                        <button
                          type="button"
                          className="btn btn-surface btn-sm btn-full"
                          disabled={busy}
                          onClick={() => runAction(() => fillEmptySeatsWithBots(room.code))}
                        >
                          <Bot size={15} /> Add AI Bots
                        </button>
                      )}

                      {!isVirtual && !isSupabaseConfigured && filledSeatsCount < 4 && (
                        <button
                          type="button"
                          className="btn btn-surface btn-sm btn-full"
                          disabled={busy}
                          onClick={() => runAction(() => fillSamplePlayers(room.code))}
                        >
                          <Users size={15} /> Fill Demo Seats
                        </button>
                      )}

                      <button
                        id="start-game-btn"
                        type="button"
                        className="btn btn-gold btn-full"
                        disabled={busy || filledSeatsCount < 4}
                        onClick={() => runAction(() => startGame(room.code))}
                      >
                        <Play size={16} /> Deal &amp; Start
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
                      ? 'Your Bid!'
                      : `${room.seats[activeBidderSeat]?.name ?? 'Player'}'s Bid`
                    : 'All Bids In'}
                </div>
                <div className="center-sub tabular">
                  Table Bid: <strong>{totalBids}</strong> / 13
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

            {!isVirtual && room.status === 'playing' && (
              <div className="center-pill-card playing-stage">
                <CenterTrickFan />
                <div className="center-kicker">Round {room.current_round}</div>
                <div className="center-headline">Play the Hand</div>
                <div className="center-sub">
                  <strong>{room.seats[firstLeadSeat]?.name}</strong> leads · Bid{' '}
                  <strong className="tabular">{totalBids}/13</strong>
                </div>

                {room.mode === 'partners' && (
                  <div className="team-bid-summary tabular">
                    <span className="team-bid-pill gold">
                      N/S Bid: <strong>{teamABid}</strong>
                    </span>
                    <span className="team-bid-pill ivory">
                      E/W Bid: <strong>{teamBBid}</strong>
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
                  Enter Books Won <ArrowRight size={16} />
                </button>
              </div>
            )}

            {!isVirtual && room.status === 'tricks' && (
              <div className="center-pill-card">
                <div className="center-kicker">Round {room.current_round}</div>
                <div className="center-headline">Books Won</div>
                <div className="center-sub">All 4 counts must total 13.</div>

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
                <div
                  className="center-headline"
                  style={{ color: 'var(--gold-bright)', fontSize: '1.25rem' }}
                >
                  {room.winner.key === 'TIE' ? 'Tie Game!' : `${room.winner.label} Wins!`}
                </div>
                <div className="center-sub tabular">
                  {room.mode === 'partners'
                    ? `${room.team_names.A}: ${room.winner.finalScores.A}  ·  ${room.team_names.B}: ${room.winner.finalScores.B}`
                    : [0, 1, 2, 3]
                        .map((s) => `${room.seats[s]?.name}: ${room.winner?.finalScores[String(s)]}`)
                        .join(' · ')}
                </div>
                {roomHasBot(room) && (
                  <div
                    style={{
                      marginTop: 8,
                      fontSize: '0.88rem',
                      fontWeight: 700,
                      color: 'var(--text-secondary)',
                    }}
                  >
                    Unranked table · Bot games don&apos;t count toward stats
                  </div>
                )}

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

      {/* VIRTUAL MODE BIDDING: Large Fanned Hand right below felt so you can count winners clearly */}
      {isVirtual && vs && mySeatIndex !== null && room.status === 'bidding' && myHand.length > 0 && (
        <div className="sp-bidding-hand-strip">
          {!virtualHandRevealed && (
            <div style={{ display: 'flex', justifyContent: 'center', marginBottom: 8 }}>
              <button
                type="button"
                className="btn btn-gold btn-sm"
                disabled={busy}
                onClick={() => {
                  playCardSnap();
                  runAction(() => revealVirtualHand(room.code, mySeatIndex));
                }}
              >
                <Eye size={14} /> Flip &amp; Look at My 13 Cards
              </button>
            </div>
          )}
          <div className="sp-hand-fan bidding-fan">
            {myHand.map((card, idx) => {
              const mid = (myHand.length - 1) / 2;
              const norm = mid > 0 ? (idx - mid) / mid : 0;
              return (
                <VirtualPlayCard
                  key={card.id}
                  card={card}
                  size="hand"
                  faceDown={!virtualHandRevealed}
                  style={
                    {
                      '--fan-rot': `${(norm * 4).toFixed(2)}deg`,
                      '--fan-y': `${Math.round(Math.abs(norm) * Math.abs(norm) * 10)}px`,
                    } as React.CSSProperties
                  }
                  onClick={
                    !virtualHandRevealed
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

      {/* Bid Picker Dock */}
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

          {isVirtual && targetBidSeat === mySeatIndex && !virtualHandRevealed ? (
            <div className="nil-row">
              <button
                type="button"
                className="nil-btn blind-nil"
                disabled={busy}
                onClick={() => {
                  playSoftTap();
                  setPendingNilConfirm({
                    seatIndex: targetBidSeat,
                    blindNil: true,
                    isEdit: false,
                  });
                }}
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
                  onClick={() => {
                    playSoftTap();
                    setPendingNilConfirm({
                      seatIndex: targetBidSeat,
                      blindNil: false,
                      isEdit: hostEditingBidSeat !== null,
                    });
                  }}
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
                  onClick={() => {
                    playSoftTap();
                    setPendingNilConfirm({
                      seatIndex: targetBidSeat,
                      blindNil: true,
                      isEdit: hostEditingBidSeat !== null,
                    });
                  }}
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
                            expectedRound: room.current_round,
                            allowEditExisting: hostEditingBidSeat !== null,
                            isHostOverride: isHost && hostEditingBidSeat !== null,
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

      {/* PHYSICAL MODE: Trick Entry Dock */}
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
            <span style={{ fontSize: '0.86rem', color: 'var(--text-secondary)' }}>
              {
                allRooms.filter(
                  (r) => r.session_id === room.session_id && isStatsEligibleRoom(r)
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
              {canEndGameEarly && (
                <button
                  type="button"
                  className="btn btn-surface btn-sm"
                  disabled={busy}
                  onClick={() => setShowEndEarlyConfirm(true)}
                >
                  <Flag size={13} /> End Early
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

      {renderEndEarlyModal()}

      {pendingNilConfirm && (
        <div className="modal-backdrop" onClick={() => setPendingNilConfirm(null)}>
          <div
            className="modal-card"
            style={{ maxWidth: 400, textAlign: 'center' }}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="modal-header" style={{ justifyContent: 'center', marginBottom: 10 }}>
              <h2>
                {pendingNilConfirm.blindNil ? '★ Confirm Blind Nil?' : '♠ Confirm Nil Bid?'}
              </h2>
            </div>

            <p style={{ margin: '0 0 18px', fontSize: '0.94rem', color: 'var(--text-secondary)', lineHeight: 1.5 }}>
              {pendingNilConfirm.blindNil ? (
                <>
                  Going <strong style={{ color: '#ffb8bd' }}>Blind Nil</strong> without looking at your cards awards{' '}
                  <strong style={{ color: 'var(--success)' }}>+{room.rules.blindNilPoints} pts</strong> if you take{' '}
                  <strong>0 tricks</strong>, or{' '}
                  <strong style={{ color: 'var(--danger)' }}>-{room.rules.blindNilPoints} pts</strong> if you take even one!
                </>
              ) : (
                <>
                  Going <strong style={{ color: 'var(--gold-light)' }}>Nil</strong> awards{' '}
                  <strong style={{ color: 'var(--success)' }}>+{room.rules.nilPoints} pts</strong> if you take{' '}
                  <strong>0 tricks</strong>, or{' '}
                  <strong style={{ color: 'var(--danger)' }}>-{room.rules.nilPoints} pts</strong> if you win even one!
                </>
              )}
            </p>

            <div style={{ display: 'flex', gap: 10 }}>
              <button
                type="button"
                className="btn btn-surface btn-full"
                onClick={() => setPendingNilConfirm(null)}
              >
                Cancel
              </button>
              <button
                type="button"
                className={`btn btn-full ${pendingNilConfirm.blindNil ? 'btn-danger' : 'btn-gold'}`}
                disabled={busy}
                onClick={() => {
                  const confirm = pendingNilConfirm;
                  setPendingNilConfirm(null);
                  runAction(async () => {
                    await submitBid({
                      roomCode: room.code,
                      seatIndex: confirm.seatIndex,
                      bid: 0,
                      blindNil: confirm.blindNil,
                      expectedRound: room.current_round,
                      allowEditExisting: confirm.isEdit,
                      isHostOverride: isHost && confirm.isEdit,
                    });
                    setHostEditingBidSeat(null);
                    setProxySeat(null);
                  });
                }}
              >
                {pendingNilConfirm.blindNil ? 'Yes, Go Blind Nil!' : 'Yes, Go Nil!'}
              </button>
            </div>
          </div>
        </div>
      )}

      {showQuickChat && (
        <QuickChatPicker
          onSendMessage={handleSendQuickMessage}
          onClose={() => setShowQuickChat(false)}
        />
      )}
      {showQr && <QrInviteModal roomCode={room.code} onClose={() => setShowQr(false)} />}
      {showScorecard && (
        <ScorecardModal
          room={room}
          canEndEarly={canEndGameEarly}
          onRequestEndEarly={() => setShowEndEarlyConfirm(true)}
          onClose={() => setShowScorecard(false)}
        />
      )}
    </div>
  );
}
