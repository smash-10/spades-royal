import type {
  BidEntry,
  GameMode,
  GameNightSession,
  Profile,
  Room,
  RoomRules,
  SeatIndex,
  SeatPlayer,
  TableQuickMessage,
  VirtualState,
} from '../types/spades';
import { hashPin } from './avatars';
import {
  createRematchSeats,
  deriveTeamNames,
  evaluateEarlyWinner,
  getActiveBidderSeat,
  getLastPlacedBidSeat,
  getLatestScores,
  getTotalTricksEntered,
  scoreRound,
} from './spadesEngine';
import { isSupabaseConfigured, supabase } from './supabaseClient';
import { dealVirtualState, determineTrickWinner, getLegalCards } from './virtualDeck';

const STORAGE_PROFILES = 'spades_royal_profiles_v1';
const STORAGE_SESSIONS = 'spades_royal_sessions_v1';
const STORAGE_ROOMS = 'spades_royal_rooms_v1';
const STORAGE_ACTIVE_PROFILE = 'spades_royal_active_profile_id';
const CHANNEL_NAME = 'spades_royal_live_sync_v1';

const CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

const BOT_ROSTER = [
  { id: 'bot-ace-0001', name: 'AceBot', avatar: 'spade-gold' },
  { id: 'bot-duchess-0002', name: 'DuchessBot', avatar: 'diamond-ruby' },
  { id: 'bot-baron-0003', name: 'BaronBot', avatar: 'crown-royal' },
  { id: 'bot-viper-0004', name: 'ViperBot', avatar: 'club-emerald' },
];

function uuid(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0;
    const v = c === 'x' ? r : (r & 0x3) | 0x8;
    return v.toString(16);
  });
}

function generateRoomCode(): string {
  let code = '';
  for (let i = 0; i < 4; i++) {
    code += CODE_CHARS[Math.floor(Math.random() * CODE_CHARS.length)];
  }
  return code;
}

/**
 * Transparently pack/unpack virtual_state & last_message inside team_names JSONB
 * so Virtual Deck & Live Quick Messages work immediately with zero Supabase SQL migrations!
 */
interface RawDbTeamNames {
  A: string;
  B: string;
  _virtual?: VirtualState | null;
  _msg?: TableQuickMessage | null;
}

function packTeamNames(room: Room): RawDbTeamNames {
  return {
    A: room.team_names.A,
    B: room.team_names.B,
    ...(room.virtual_state ? { _virtual: room.virtual_state } : {}),
    ...(room.last_message ? { _msg: room.last_message } : {}),
  };
}

function hydrateRoom(raw: Room & { team_names?: RawDbTeamNames }): Room {
  const tn = raw.team_names ?? { A: 'Gold Team (N/S)', B: 'Ivory Team (E/W)' };
  const virtualState = raw.virtual_state ?? tn._virtual ?? null;
  const lastMessage = raw.last_message ?? tn._msg ?? null;
  return {
    ...raw,
    team_names: { A: tn.A, B: tn.B },
    virtual_state: virtualState,
    last_message: lastMessage,
  };
}

function readLocal<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return fallback;
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

let broadcastChannel: BroadcastChannel | null = null;
const localListeners = new Set<() => void>();

function getBroadcastChannel(): BroadcastChannel | null {
  if (typeof BroadcastChannel === 'undefined') return null;
  if (!broadcastChannel) {
    broadcastChannel = new BroadcastChannel(CHANNEL_NAME);
    broadcastChannel.onmessage = () => {
      localListeners.forEach((fn) => fn());
    };
  }
  return broadcastChannel;
}

if (typeof window !== 'undefined') {
  window.addEventListener('storage', (e) => {
    if (
      e.key === STORAGE_ROOMS ||
      e.key === STORAGE_PROFILES ||
      e.key === STORAGE_SESSIONS
    ) {
      localListeners.forEach((fn) => fn());
    }
  });
}

function writeLocal<T>(key: string, value: T): void {
  localStorage.setItem(key, JSON.stringify(value));
  localListeners.forEach((fn) => fn());
  getBroadcastChannel()?.postMessage({ key, ts: Date.now() });
}

export function getSavedProfileId(): string | null {
  try {
    return localStorage.getItem(STORAGE_ACTIVE_PROFILE);
  } catch {
    return null;
  }
}

export function setSavedProfileId(id: string | null): void {
  try {
    if (id) {
      localStorage.setItem(STORAGE_ACTIVE_PROFILE, id);
    } else {
      localStorage.removeItem(STORAGE_ACTIVE_PROFILE);
    }
  } catch {
    // ignore
  }
}

// ==========================================
// Profiles
// ==========================================

export async function listProfiles(): Promise<Profile[]> {
  if (isSupabaseConfigured && supabase) {
    const { data, error } = await supabase
      .from('profiles')
      .select('*')
      .order('created_at', { ascending: true });
    if (error) throw new Error(error.message);
    return (data ?? []) as Profile[];
  }
  return readLocal<Profile[]>(STORAGE_PROFILES, []);
}

export async function createProfile(
  name: string,
  avatar: string,
  pin?: string
): Promise<Profile> {
  const cleanName = name.trim();
  if (!cleanName) throw new Error('Please enter a display name.');
  if (cleanName.length > 20) throw new Error('Name must be 20 characters or fewer.');

  const existing = await listProfiles();
  if (existing.some((p) => p.name.toLowerCase() === cleanName.toLowerCase())) {
    throw new Error(`A player named "${cleanName}" already exists. Pick them from the roster!`);
  }

  const pinHash = pin && pin.trim().length > 0 ? await hashPin(pin) : null;
  const profile: Profile = {
    id: uuid(),
    name: cleanName,
    avatar,
    pin_hash: pinHash,
    created_at: new Date().toISOString(),
  };

  if (isSupabaseConfigured && supabase) {
    const { data, error } = await supabase
      .from('profiles')
      .insert(profile)
      .select()
      .single();
    if (error) throw new Error(error.message);
    return data as Profile;
  }

  writeLocal(STORAGE_PROFILES, [...existing, profile]);
  return profile;
}

export async function verifyProfilePin(profile: Profile, pin: string): Promise<boolean> {
  if (!profile.pin_hash) return true;
  const candidate = await hashPin(pin);
  return candidate === profile.pin_hash;
}

export async function updateProfileAvatar(profileId: string, avatar: string): Promise<Profile> {
  if (isSupabaseConfigured && supabase) {
    const { data, error } = await supabase
      .from('profiles')
      .update({ avatar })
      .eq('id', profileId)
      .select()
      .single();
    if (error) throw new Error(error.message);
    return data as Profile;
  }

  const existing = readLocal<Profile[]>(STORAGE_PROFILES, []);
  let updated: Profile | null = null;
  const next = existing.map((p) => {
    if (p.id === profileId) {
      updated = { ...p, avatar };
      return updated;
    }
    return p;
  });
  if (!updated) throw new Error('Profile not found.');
  writeLocal(STORAGE_PROFILES, next);
  return updated;
}

// ==========================================
// Sessions (Game Nights)
// ==========================================

export async function listSessions(): Promise<GameNightSession[]> {
  if (isSupabaseConfigured && supabase) {
    const { data, error } = await supabase
      .from('sessions')
      .select('*')
      .order('created_at', { ascending: false });
    if (error) throw new Error(error.message);
    return (data ?? []) as GameNightSession[];
  }
  const sessions = readLocal<GameNightSession[]>(STORAGE_SESSIONS, []);
  return [...sessions].sort(
    (a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime()
  );
}

export async function createSession(title?: string): Promise<GameNightSession> {
  const now = new Date();
  const defaultTitle =
    title?.trim() ||
    `${now.toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' })} Spades Night`;

  const session: GameNightSession = {
    id: uuid(),
    title: defaultTitle,
    created_at: now.toISOString(),
  };

  if (isSupabaseConfigured && supabase) {
    const { data, error } = await supabase
      .from('sessions')
      .insert(session)
      .select()
      .single();
    if (error) throw new Error(error.message);
    return data as GameNightSession;
  }

  const existing = readLocal<GameNightSession[]>(STORAGE_SESSIONS, []);
  writeLocal(STORAGE_SESSIONS, [session, ...existing]);
  return session;
}

// ==========================================
// Rooms
// ==========================================

export async function listRooms(): Promise<Room[]> {
  if (isSupabaseConfigured && supabase) {
    const { data, error } = await supabase
      .from('rooms')
      .select('*')
      .order('updated_at', { ascending: false })
      .limit(150);
    if (error) throw new Error(error.message);
    return ((data ?? []) as (Room & { team_names?: RawDbTeamNames })[]).map(hydrateRoom);
  }
  const rooms = readLocal<Room[]>(STORAGE_ROOMS, []).map(hydrateRoom);
  return [...rooms].sort(
    (a, b) => new Date(b.updated_at).getTime() - new Date(a.updated_at).getTime()
  );
}

export async function getRoomByCode(code: string): Promise<Room | null> {
  const normalized = code.trim().toUpperCase();
  if (!normalized) return null;

  if (isSupabaseConfigured && supabase) {
    const { data, error } = await supabase
      .from('rooms')
      .select('*')
      .eq('code', normalized)
      .maybeSingle();
    if (error) throw new Error(error.message);
    return data ? hydrateRoom(data as Room & { team_names?: RawDbTeamNames }) : null;
  }

  const rooms = readLocal<Room[]>(STORAGE_ROOMS, []);
  const found = rooms.find((r) => r.code === normalized);
  return found ? hydrateRoom(found) : null;
}

async function saveRoom(room: Room): Promise<Room> {
  const updated: Room = { ...room, updated_at: new Date().toISOString() };

  if (isSupabaseConfigured && supabase) {
    const { data, error } = await supabase
      .from('rooms')
      .update({
        status: updated.status,
        dealer_seat: updated.dealer_seat,
        current_round: updated.current_round,
        seats: updated.seats,
        current_bids: updated.current_bids,
        current_tricks: updated.current_tricks,
        rounds: updated.rounds,
        team_names: packTeamNames(updated),
        winner: updated.winner,
        rematch_room_code: updated.rematch_room_code,
        rules: updated.rules,
        mode: updated.mode,
        updated_at: updated.updated_at,
      })
      .eq('id', updated.id)
      .select()
      .single();
    if (error) throw new Error(error.message);
    return hydrateRoom(data as Room & { team_names?: RawDbTeamNames });
  }

  const rooms = readLocal<Room[]>(STORAGE_ROOMS, []);
  const next = rooms.map((r) => (r.id === updated.id ? updated : r));
  writeLocal(STORAGE_ROOMS, next);
  return updated;
}

export async function createRoom(params: {
  hostProfile: Profile;
  mode: GameMode;
  rules: RoomRules;
  sessionId?: string;
  sessionTitle?: string;
}): Promise<Room> {
  let sessionId = params.sessionId;
  if (!sessionId) {
    const session = await createSession(params.sessionTitle);
    sessionId = session.id;
  }

  let code = generateRoomCode();
  for (let attempt = 0; attempt < 6; attempt++) {
    const clash = await getRoomByCode(code);
    if (!clash) break;
    code = generateRoomCode();
  }

  const now = new Date().toISOString();
  const initialSeats: (SeatPlayer | null)[] = [
    {
      seatIndex: 0,
      profileId: params.hostProfile.id,
      name: params.hostProfile.name,
      avatar: params.hostProfile.avatar,
      joinedAt: now,
    },
    null,
    null,
    null,
  ];

  const room: Room = {
    id: uuid(),
    code,
    session_id: sessionId,
    host_profile_id: params.hostProfile.id,
    mode: params.mode,
    rules: { tableType: 'physical', ...params.rules },
    status: 'lobby',
    dealer_seat: 0,
    current_round: 1,
    seats: initialSeats,
    current_bids: {},
    current_tricks: {},
    rounds: [],
    team_names: deriveTeamNames(initialSeats),
    virtual_state: null,
    winner: null,
    rematch_room_code: null,
    created_at: now,
    updated_at: now,
  };

  if (isSupabaseConfigured && supabase) {
    const { virtual_state: _ignored, ...dbInsert } = room;
    void _ignored;
    const { data, error } = await supabase
      .from('rooms')
      .insert({ ...dbInsert, team_names: packTeamNames(room) })
      .select()
      .single();
    if (error) throw new Error(error.message);
    return hydrateRoom(data as Room & { team_names?: RawDbTeamNames });
  }

  const rooms = readLocal<Room[]>(STORAGE_ROOMS, []);
  writeLocal(STORAGE_ROOMS, [room, ...rooms]);
  return room;
}

export async function claimSeat(
  roomCode: string,
  seatIndex: SeatIndex,
  profile: Profile
): Promise<Room> {
  const room = await getRoomByCode(roomCode);
  if (!room) throw new Error('Room not found.');
  if (room.status !== 'lobby') {
    throw new Error('Seating is locked once the game has started.');
  }

  const targetSeat = room.seats[seatIndex];
  if (targetSeat && targetSeat.profileId !== profile.id) {
    throw new Error(`Seat is already taken by ${targetSeat.name}.`);
  }

  const nextSeats = room.seats.map((s) =>
    s && s.profileId === profile.id ? null : s
  );
  nextSeats[seatIndex] = {
    seatIndex,
    profileId: profile.id,
    name: profile.name,
    avatar: profile.avatar,
    joinedAt: new Date().toISOString(),
  };

  return saveRoom({
    ...room,
    seats: nextSeats,
    team_names: deriveTeamNames(nextSeats),
  });
}

export async function vacateSeat(roomCode: string, seatIndex: SeatIndex): Promise<Room> {
  const room = await getRoomByCode(roomCode);
  if (!room) throw new Error('Room not found.');
  if (room.status !== 'lobby') throw new Error('Cannot vacate seats after game starts.');

  const nextSeats = [...room.seats];
  nextSeats[seatIndex] = null;

  return saveRoom({
    ...room,
    seats: nextSeats,
    team_names: deriveTeamNames(nextSeats),
  });
}

export async function fillEmptySeatsWithBots(roomCode: string): Promise<Room> {
  const room = await getRoomByCode(roomCode);
  if (!room) throw new Error('Room not found.');
  if (room.status !== 'lobby') return room;

  const takenIds = new Set(
    room.seats.filter((s): s is SeatPlayer => Boolean(s)).map((s) => s.profileId)
  );
  const nextSeats = [...room.seats];
  const now = new Date().toISOString();

  for (let i = 0; i < 4; i++) {
    if (nextSeats[i]) continue;
    const bot = BOT_ROSTER.find((b) => !takenIds.has(b.id)) ?? {
      id: `bot-${i}-${Date.now()}`,
      name: `SpadesBot ${i + 1}`,
      avatar: 'knight-navy',
    };
    takenIds.add(bot.id);
    nextSeats[i] = {
      seatIndex: i as SeatIndex,
      profileId: bot.id,
      name: bot.name,
      avatar: bot.avatar,
      isBot: true,
      joinedAt: now,
    };
  }

  return saveRoom({
    ...room,
    seats: nextSeats,
    team_names: deriveTeamNames(nextSeats),
  });
}

export async function rotateLobbyDealer(roomCode: string): Promise<Room> {
  const room = await getRoomByCode(roomCode);
  if (!room) throw new Error('Room not found.');
  if (room.status !== 'lobby') return room;
  return saveRoom({
    ...room,
    dealer_seat: ((room.dealer_seat + 1) % 4) as SeatIndex,
  });
}

export async function fillSamplePlayers(roomCode: string): Promise<Room> {
  const room = await getRoomByCode(roomCode);
  if (!room) throw new Error('Room not found.');
  if (room.status !== 'lobby') return room;

  const sampleDefs = [
    { name: 'Elena', avatar: 'diamond-ruby' },
    { name: 'Marcus', avatar: 'crown-royal' },
    { name: 'Devon', avatar: 'club-emerald' },
    { name: 'Sora', avatar: 'knight-navy' },
  ];

  const existingProfiles = await listProfiles();
  const takenIds = new Set(
    room.seats.filter((s): s is SeatPlayer => Boolean(s)).map((s) => s.profileId)
  );
  const nextSeats = [...room.seats];

  for (let i = 0; i < 4; i++) {
    if (nextSeats[i]) continue;
    let chosen: Profile | undefined;
    for (const def of sampleDefs) {
      let prof = existingProfiles.find(
        (p) => p.name.toLowerCase() === def.name.toLowerCase()
      );
      if (!prof) {
        prof = await createProfile(def.name, def.avatar);
        existingProfiles.push(prof);
      }
      if (!takenIds.has(prof.id)) {
        chosen = prof;
        break;
      }
    }
    if (chosen) {
      takenIds.add(chosen.id);
      nextSeats[i] = {
        seatIndex: i as SeatIndex,
        profileId: chosen.id,
        name: chosen.name,
        avatar: chosen.avatar,
        joinedAt: new Date().toISOString(),
      };
    }
  }

  return saveRoom({
    ...room,
    seats: nextSeats,
    team_names: deriveTeamNames(nextSeats),
  });
}

export async function startGame(roomCode: string): Promise<Room> {
  const room = await getRoomByCode(roomCode);
  if (!room) throw new Error('Room not found.');
  if (room.seats.some((s) => !s)) {
    throw new Error('All 4 seats must be filled before starting.');
  }

  const isVirtual = room.rules.tableType === 'virtual';

  return saveRoom({
    ...room,
    status: 'bidding',
    current_round: 1,
    current_bids: {},
    current_tricks: isVirtual ? { 0: 0, 1: 0, 2: 0, 3: 0 } : {},
    virtual_state: isVirtual ? dealVirtualState(room.dealer_seat) : null,
    team_names: deriveTeamNames(room.seats),
  });
}

export async function revealVirtualHand(
  roomCode: string,
  seatIndex: SeatIndex
): Promise<Room> {
  const room = await getRoomByCode(roomCode);
  if (!room || !room.virtual_state) throw new Error('Virtual table not active.');
  return saveRoom({
    ...room,
    virtual_state: {
      ...room.virtual_state,
      revealedSeats: {
        ...room.virtual_state.revealedSeats,
        [seatIndex]: true,
      },
    },
  });
}

export async function submitBid(params: {
  roomCode: string;
  seatIndex: SeatIndex;
  bid: number;
  blindNil?: boolean;
  expectedRound?: number;
  allowEditExisting?: boolean;
  isHostOverride?: boolean;
}): Promise<Room> {
  const room = await getRoomByCode(params.roomCode);
  if (!room) throw new Error('Room not found.');

  const canEditExisting = Boolean(params.allowEditExisting && params.isHostOverride);

  if (room.status !== 'bidding' && !(canEditExisting && room.status === 'playing')) {
    throw new Error('Bidding is not open right now.');
  }

  if (
    typeof params.expectedRound === 'number' &&
    room.current_round !== params.expectedRound
  ) {
    return room;
  }

  const activeSeat = getActiveBidderSeat(room.dealer_seat, room.current_bids);
  const alreadyBid = Boolean(room.current_bids[params.seatIndex]);

  if (canEditExisting) {
    if (!alreadyBid) {
      throw new Error('Bids must be entered in clockwise turn order.');
    }
  } else {
    // Strict clockwise turn-order enforcement for ALL players (humans, bots, and host proxy)
    if (alreadyBid) {
      throw new Error('A bid has already been submitted for this seat.');
    }
    if (activeSeat !== params.seatIndex) {
      throw new Error('Please wait for your turn in the bidding rotation.');
    }
  }

  const bidEntry: BidEntry = {
    bid: params.bid,
    blindNil: params.bid === 0 ? Boolean(params.blindNil) : false,
    placedAt: new Date().toISOString(),
  };

  const nextBids: Record<number, BidEntry> = {
    ...room.current_bids,
    [params.seatIndex]: bidEntry,
  };

  const allFourBid = [0, 1, 2, 3].every((s) => Boolean(nextBids[s]));

  let nextVirtual = room.virtual_state ?? null;
  if (nextVirtual) {
    nextVirtual = {
      ...nextVirtual,
      revealedSeats: allFourBid
        ? { 0: true, 1: true, 2: true, 3: true }
        : { ...nextVirtual.revealedSeats, [params.seatIndex]: true },
    };
  }

  return saveRoom({
    ...room,
    current_bids: nextBids,
    virtual_state: nextVirtual,
    status: allFourBid ? 'playing' : 'bidding',
  });
}

export async function undoLastBid(roomCode: string): Promise<Room> {
  const room = await getRoomByCode(roomCode);
  if (!room) throw new Error('Room not found.');
  if (room.status !== 'bidding' && room.status !== 'playing') {
    throw new Error('Can only undo bids during bidding or before cards are played.');
  }
  if (
    room.virtual_state &&
    (room.virtual_state.trickNumber > 1 || room.virtual_state.currentTrick.length > 0)
  ) {
    throw new Error('Cannot undo bids once cards have been played.');
  }

  const lastSeat = getLastPlacedBidSeat(room.dealer_seat, room.current_bids);
  if (lastSeat === null) return room;

  const nextBids = { ...room.current_bids };
  delete nextBids[lastSeat];

  return saveRoom({
    ...room,
    current_bids: nextBids,
    status: 'bidding',
  });
}

// ==========================================
// Virtual Card Play Actions
// ==========================================

export async function playVirtualCard(params: {
  roomCode: string;
  seatIndex: SeatIndex;
  cardId: string;
}): Promise<Room> {
  const room = await getRoomByCode(params.roomCode);
  if (!room || !room.virtual_state) throw new Error('Virtual deck is not active.');
  if (room.status !== 'playing') throw new Error('Not currently playing a hand.');

  const vs = room.virtual_state;
  if (vs.trickComplete) return room;
  if (vs.turnSeat !== params.seatIndex) {
    throw new Error('Please wait for your turn to play.');
  }

  const hand = vs.hands[params.seatIndex] ?? [];
  const chosen = hand.find((c) => c.id === params.cardId);
  if (!chosen) throw new Error('Card not found in hand.');

  const legal = getLegalCards(hand, vs.currentTrick, vs.spadesBroken);
  if (!legal.some((c) => c.id === chosen.id)) {
    throw new Error('That card is not a legal play right now.');
  }

  const nextHand = hand.filter((c) => c.id !== chosen.id);
  const nextHands = { ...vs.hands, [params.seatIndex]: nextHand };
  const nextTrick = [...vs.currentTrick, { seatIndex: params.seatIndex, card: chosen }];
  const justBrokeSpades = !vs.spadesBroken && chosen.suit === 'spades';
  const nextSpadesBroken = vs.spadesBroken || chosen.suit === 'spades';

  if (nextTrick.length < 4) {
    return saveRoom({
      ...room,
      virtual_state: {
        ...vs,
        hands: nextHands,
        currentTrick: nextTrick,
        spadesBroken: nextSpadesBroken,
        spadesJustBroken: justBrokeSpades,
        turnSeat: ((params.seatIndex + 1) % 4) as SeatIndex,
      },
    });
  }

  // 4th card completes the trick! Pause briefly so everyone sees all 4 cards & winner
  const winnerSeat = determineTrickWinner(nextTrick);
  const nextTricks = {
    0: room.current_tricks[0] ?? 0,
    1: room.current_tricks[1] ?? 0,
    2: room.current_tricks[2] ?? 0,
    3: room.current_tricks[3] ?? 0,
    [winnerSeat]: (room.current_tricks[winnerSeat] ?? 0) + 1,
  };

  return saveRoom({
    ...room,
    current_tricks: nextTricks,
    virtual_state: {
      ...vs,
      hands: nextHands,
      currentTrick: nextTrick,
      spadesBroken: nextSpadesBroken,
      spadesJustBroken: justBrokeSpades,
      trickComplete: true,
      trickWinnerSeat: winnerSeat,
      turnSeat: winnerSeat,
    },
  });
}

export async function collectCompletedTrick(roomCode: string): Promise<Room> {
  const room = await getRoomByCode(roomCode);
  if (!room || !room.virtual_state) return room!;
  const vs = room.virtual_state;
  if (!vs.trickComplete || vs.trickWinnerSeat === null) return room;

  const winnerSeat = vs.trickWinnerSeat;

  // Still tricks left in this hand
  if (vs.trickNumber < 13) {
    return saveRoom({
      ...room,
      virtual_state: {
        ...vs,
        trickNumber: vs.trickNumber + 1,
        leadSeat: winnerSeat,
        turnSeat: winnerSeat,
        currentTrick: [],
        trickComplete: false,
        trickWinnerSeat: null,
        spadesJustBroken: false,
        lastTrick: {
          trickNumber: vs.trickNumber,
          cards: vs.currentTrick,
          winnerSeat,
        },
      },
    });
  }

  // Trick 13 done -> Score round automatically & deal next round (or finish game)!
  const { roundRecord, winner } = scoreRound(room);
  const nextRounds = [...room.rounds, roundRecord];

  if (winner) {
    return saveRoom({
      ...room,
      rounds: nextRounds,
      status: 'finished',
      winner,
      current_bids: {},
      current_tricks: {},
      virtual_state: null,
    });
  }

  const nextDealer = ((room.dealer_seat + 1) % 4) as SeatIndex;
  return saveRoom({
    ...room,
    rounds: nextRounds,
    status: 'bidding',
    current_round: room.current_round + 1,
    dealer_seat: nextDealer,
    current_bids: {},
    current_tricks: { 0: 0, 1: 0, 2: 0, 3: 0 },
    virtual_state: dealVirtualState(nextDealer),
  });
}

// ==========================================
// Physical Scorekeeper Trick Actions
// ==========================================

export async function beginTrickEntry(roomCode: string): Promise<Room> {
  const room = await getRoomByCode(roomCode);
  if (!room) throw new Error('Room not found.');
  if (room.status !== 'playing') return room;

  return saveRoom({
    ...room,
    status: 'tricks',
    current_tricks: {},
  });
}

export async function submitTricks(params: {
  roomCode: string;
  seatIndex: SeatIndex;
  tricks: number;
}): Promise<Room> {
  const room = await getRoomByCode(params.roomCode);
  if (!room) throw new Error('Room not found.');
  if (room.status !== 'tricks') {
    throw new Error('Trick entry is not active yet.');
  }
  if (params.tricks < 0 || params.tricks > 13) {
    throw new Error('Tricks must be between 0 and 13.');
  }

  return saveRoom({
    ...room,
    current_tricks: {
      ...room.current_tricks,
      [params.seatIndex]: params.tricks,
    },
  });
}

export async function scoreCurrentRound(roomCode: string): Promise<Room> {
  const room = await getRoomByCode(roomCode);
  if (!room) throw new Error('Room not found.');
  if (room.status !== 'tricks') {
    throw new Error('Cannot score until tricks are entered.');
  }

  const check = getTotalTricksEntered(room.current_tricks);
  if (!check.isValid) {
    throw new Error(
      `All 4 players must enter tricks and total must equal 13 (currently ${check.sum}).`
    );
  }

  const { roundRecord, winner } = scoreRound(room);
  const nextRounds = [...room.rounds, roundRecord];

  if (winner) {
    return saveRoom({
      ...room,
      rounds: nextRounds,
      status: 'finished',
      winner,
      current_bids: {},
      current_tricks: {},
    });
  }

  return saveRoom({
    ...room,
    rounds: nextRounds,
    status: 'bidding',
    current_round: room.current_round + 1,
    dealer_seat: ((room.dealer_seat + 1) % 4) as SeatIndex,
    current_bids: {},
    current_tricks: {},
  });
}

export async function undoLastRound(roomCode: string): Promise<Room> {
  const room = await getRoomByCode(roomCode);
  if (!room) throw new Error('Room not found.');
  if (room.rounds.length === 0) {
    throw new Error('No completed rounds to undo.');
  }

  const lastRound = room.rounds[room.rounds.length - 1];
  const remainingRounds = room.rounds.slice(0, -1);

  if (room.rules.tableType === 'virtual') {
    // Re-deal that round fresh in Virtual mode
    return saveRoom({
      ...room,
      rounds: remainingRounds,
      status: 'bidding',
      current_round: lastRound.roundNumber,
      dealer_seat: lastRound.dealerSeat,
      current_bids: {},
      current_tricks: { 0: 0, 1: 0, 2: 0, 3: 0 },
      virtual_state: dealVirtualState(lastRound.dealerSeat),
      winner: null,
    });
  }

  return saveRoom({
    ...room,
    rounds: remainingRounds,
    status: 'tricks',
    current_round: lastRound.roundNumber,
    dealer_seat: lastRound.dealerSeat,
    current_bids: { ...lastRound.bids },
    current_tricks: { ...lastRound.tricks },
    winner: null,
  });
}

export async function createRematch(
  roomCode: string,
  swapPartners: boolean
): Promise<Room> {
  const prevRoom = await getRoomByCode(roomCode);
  if (!prevRoom) throw new Error('Room not found.');

  let code = generateRoomCode();
  for (let attempt = 0; attempt < 6; attempt++) {
    const clash = await getRoomByCode(code);
    if (!clash) break;
    code = generateRoomCode();
  }

  const now = new Date().toISOString();
  const nextSeats = createRematchSeats(prevRoom.seats, swapPartners);
  const nextDealer = ((prevRoom.dealer_seat + 1) % 4) as SeatIndex;
  const isVirtual = prevRoom.rules.tableType === 'virtual';

  const newRoom: Room = {
    id: uuid(),
    code,
    session_id: prevRoom.session_id,
    host_profile_id: prevRoom.host_profile_id,
    mode: prevRoom.mode,
    rules: { ...prevRoom.rules },
    status: 'bidding',
    dealer_seat: nextDealer,
    current_round: 1,
    seats: nextSeats,
    current_bids: {},
    current_tricks: isVirtual ? { 0: 0, 1: 0, 2: 0, 3: 0 } : {},
    rounds: [],
    team_names: deriveTeamNames(nextSeats),
    virtual_state: isVirtual ? dealVirtualState(nextDealer) : null,
    winner: null,
    rematch_room_code: null,
    created_at: now,
    updated_at: now,
  };

  if (isSupabaseConfigured && supabase) {
    const { virtual_state: _ignored, ...dbInsert } = newRoom;
    void _ignored;
    const { data, error } = await supabase
      .from('rooms')
      .insert({ ...dbInsert, team_names: packTeamNames(newRoom) })
      .select()
      .single();
    if (error) throw new Error(error.message);

    await saveRoom({ ...prevRoom, rematch_room_code: code });
    return hydrateRoom(data as Room & { team_names?: RawDbTeamNames });
  }

  const rooms = readLocal<Room[]>(STORAGE_ROOMS, []);
  const updatedPrev: Room = {
    ...prevRoom,
    rematch_room_code: code,
    updated_at: now,
  };
  writeLocal(
    STORAGE_ROOMS,
    [newRoom, ...rooms.map((r) => (r.id === prevRoom.id ? updatedPrev : r))]
  );
  return newRoom;
}

export async function endGameEarly(roomCode: string): Promise<Room> {
  const room = await getRoomByCode(roomCode);
  if (!room) throw new Error('Room not found.');
  if (room.status === 'lobby') {
    throw new Error('Cannot end a game before it has started.');
  }
  if (room.status === 'finished') {
    return room;
  }

  const currentScores = getLatestScores(room.mode, room.rounds);
  const winner = evaluateEarlyWinner(room, currentScores);

  return saveRoom({
    ...room,
    status: 'finished',
    winner,
    current_bids: {},
    current_tricks: {},
    virtual_state: null,
  });
}

export async function sendTableMessage(params: {
  roomCode: string;
  seatIndex: SeatIndex;
  profile: Profile;
  text: string;
  emoji?: string;
  isEmojiOnly?: boolean;
}): Promise<Room> {
  const room = await getRoomByCode(params.roomCode);
  if (!room) throw new Error('Room not found.');

  const msg: TableQuickMessage = {
    id: uuid(),
    seatIndex: params.seatIndex,
    senderProfileId: params.profile.id,
    senderName: params.profile.name,
    senderAvatar: params.profile.avatar,
    text: params.text,
    emoji: params.emoji,
    isEmojiOnly: Boolean(params.isEmojiOnly),
    sentAt: Date.now(),
  };

  return saveRoom({
    ...room,
    last_message: msg,
  });
}

// ==========================================
// Realtime Subscriptions (Mobile Lock-Screen Resilient)
// ==========================================

export function subscribeToRoom(
  roomCode: string,
  onRoomUpdate: (room: Room) => void
): () => void {
  const normalized = roomCode.trim().toUpperCase();

  if (isSupabaseConfigured && supabase) {
    let active = true;
    let channel: ReturnType<typeof supabase.channel> | null = null;
    let reconnectTimer: number | null = null;
    let lastSeenUpdatedAt = '';

    const emitIfFresh = (room: Room | null) => {
      if (!active || !room) return;
      if (room.updated_at !== lastSeenUpdatedAt) {
        lastSeenUpdatedAt = room.updated_at;
        onRoomUpdate(room);
      }
    };

    const syncNow = () => {
      if (!active) return;
      getRoomByCode(normalized)
        .then(emitIfFresh)
        .catch(() => {});
    };

    const connectChannel = () => {
      if (!active || !supabase) return;
      if (channel) {
        supabase.removeChannel(channel);
        channel = null;
      }

      channel = supabase
        .channel(`room:${normalized}:${Date.now()}`)
        .on(
          'postgres_changes',
          {
            event: '*',
            schema: 'public',
            table: 'rooms',
            filter: `code=eq.${normalized}`,
          },
          (payload) => {
            if (payload.new && typeof payload.new === 'object') {
              emitIfFresh(hydrateRoom(payload.new as Room & { team_names?: RawDbTeamNames }));
            }
          }
        )
        .subscribe((status) => {
          if (!active) return;
          if (status === 'SUBSCRIBED') {
            syncNow();
          } else if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT' || status === 'CLOSED') {
            if (reconnectTimer) window.clearTimeout(reconnectTimer);
            reconnectTimer = window.setTimeout(() => {
              if (active && document.visibilityState === 'visible') {
                connectChannel();
              }
            }, 1500);
          }
        });
    };

    const handleWake = () => {
      if (!active) return;
      if (document.visibilityState === 'visible') {
        syncNow();
        connectChannel();
      }
    };

    connectChannel();

    // Reconnect & resync immediately whenever phone unlocks, returns from app switch, or regains signal
    document.addEventListener('visibilitychange', handleWake);
    window.addEventListener('focus', handleWake);
    window.addEventListener('pageshow', handleWake);
    window.addEventListener('online', handleWake);

    // Lightweight 4s safety heartbeat while visible so silent mobile socket drops never freeze the table
    const heartbeat = window.setInterval(() => {
      if (active && document.visibilityState === 'visible') {
        syncNow();
      }
    }, 4000);

    return () => {
      active = false;
      if (reconnectTimer) window.clearTimeout(reconnectTimer);
      window.clearInterval(heartbeat);
      document.removeEventListener('visibilitychange', handleWake);
      window.removeEventListener('focus', handleWake);
      window.removeEventListener('pageshow', handleWake);
      window.removeEventListener('online', handleWake);
      if (channel) {
        supabase?.removeChannel(channel);
      }
    };
  }

  getBroadcastChannel();
  const listener = () => {
    getRoomByCode(normalized).then((r) => {
      if (r) onRoomUpdate(r);
    });
  };
  localListeners.add(listener);
  return () => {
    localListeners.delete(listener);
  };
}

export function subscribeToGlobal(onChange: () => void): () => void {
  if (isSupabaseConfigured && supabase) {
    let active = true;
    let channel: ReturnType<typeof supabase.channel> | null = null;

    const connect = () => {
      if (!active || !supabase) return;
      if (channel) {
        supabase.removeChannel(channel);
        channel = null;
      }
      channel = supabase
        .channel(`spades-global:${Date.now()}`)
        .on('postgres_changes', { event: '*', schema: 'public', table: 'rooms' }, onChange)
        .on('postgres_changes', { event: '*', schema: 'public', table: 'profiles' }, onChange)
        .on('postgres_changes', { event: '*', schema: 'public', table: 'sessions' }, onChange)
        .subscribe();
    };

    const handleWake = () => {
      if (!active) return;
      if (document.visibilityState === 'visible') {
        onChange();
        connect();
      }
    };

    connect();
    document.addEventListener('visibilitychange', handleWake);
    window.addEventListener('online', handleWake);

    return () => {
      active = false;
      document.removeEventListener('visibilitychange', handleWake);
      window.removeEventListener('online', handleWake);
      if (channel) {
        supabase?.removeChannel(channel);
      }
    };
  }

  getBroadcastChannel();
  localListeners.add(onChange);
  return () => {
    localListeners.delete(onChange);
  };
}
