export type GameMode = 'partners' | 'cutthroat';

export type TableType = 'physical' | 'virtual';

export type RoomStatus = 'lobby' | 'bidding' | 'playing' | 'tricks' | 'finished';

export type SeatIndex = 0 | 1 | 2 | 3;

export type TeamKey = 'A' | 'B';

export type FeltTheme = 'emerald' | 'navy' | 'crimson';

export type Suit = 'diamonds' | 'clubs' | 'hearts' | 'spades';

export type Rank = 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9 | 10 | 11 | 12 | 13 | 14;

export interface Card {
  id: string; // e.g., 'AS', '10H', '2C'
  suit: Suit;
  rank: Rank;
}

export interface PlayedCard {
  seatIndex: SeatIndex;
  card: Card;
}

export interface CompletedTrick {
  trickNumber: number;
  cards: PlayedCard[];
  winnerSeat: SeatIndex;
}

export interface VirtualState {
  hands: Record<number, Card[]>;
  trickNumber: number; // 1..13
  leadSeat: SeatIndex;
  turnSeat: SeatIndex;
  spadesBroken: boolean;
  spadesJustBroken?: boolean;
  currentTrick: PlayedCard[];
  trickComplete: boolean;
  trickWinnerSeat: SeatIndex | null;
  lastTrick: CompletedTrick | null;
  revealedSeats: Record<number, boolean>;
}

export interface AvatarOption {
  id: string;
  label: string;
  glyph: string;
  bg: string;
  accent: string;
}

export interface Profile {
  id: string;
  name: string;
  avatar: string;
  pin_hash: string | null;
  created_at: string;
}

export interface GameNightSession {
  id: string;
  title: string;
  created_at: string;
}

export interface RoomRules {
  tableType?: TableType; // defaults to 'physical' for older rooms
  targetScore: 250 | 300 | 500;
  bagPenaltyThreshold: number; // 10 standard, 0 disabled
  bagPenaltyPoints: number; // -100 standard
  nilPoints: number; // 100 standard
  blindNilPoints: number; // 200 standard
  allowBlindNil: boolean;
  blindNilOnlyWhenDown: boolean;
  tenForTwoHundred: boolean;
  minTeamBid: number; // 0 = no minimum, 4 = classic 4-bid floor
}

export interface SeatPlayer {
  seatIndex: SeatIndex;
  profileId: string;
  name: string;
  avatar: string;
  isBot?: boolean;
  joinedAt: string;
}

export interface BidEntry {
  bid: number; // 0 = Nil / Blind Nil, 1..13 = regular bid
  blindNil?: boolean;
  placedAt: string;
}

export type RoundEventType =
  | 'nil_made'
  | 'nil_set'
  | 'blind_nil_made'
  | 'blind_nil_set'
  | 'set'
  | 'bagged'
  | 'ten_for_200';

export interface RoundEvent {
  type: RoundEventType;
  actorLabel: string;
  team?: TeamKey;
  seatIndex?: SeatIndex;
  pointsDelta: number;
}

export interface ScoreMap {
  // In partners mode: keys 'A' and 'B'. In cutthroat mode: keys '0','1','2','3'.
  [key: string]: number;
}

export interface RoundBreakdownItem {
  label: string;
  bidSummary: string;
  tricksWon: number;
  baseDelta: number;
  nilDelta: number;
  bagDelta: number;
  bagPenaltyDelta: number;
  totalDelta: number;
  newScore: number;
  newBags: number;
}

export interface RoundRecord {
  roundNumber: number;
  dealerSeat: SeatIndex;
  bids: Record<number, BidEntry>;
  tricks: Record<number, number>;
  scoreDeltas: ScoreMap;
  cumulativeScores: ScoreMap;
  bagsDeltas: ScoreMap;
  cumulativeBags: ScoreMap;
  breakdown: Record<string, RoundBreakdownItem>;
  events: RoundEvent[];
  completedAt: string;
}

export interface WinnerInfo {
  type: 'team' | 'player';
  key: string; // 'A' | 'B' or '0'..'3'
  label: string;
  winnerProfileIds: string[];
  finalScores: ScoreMap;
}

export interface TableQuickMessage {
  id: string;
  seatIndex: SeatIndex;
  senderProfileId: string;
  senderName: string;
  senderAvatar: string;
  text: string;
  emoji?: string;
  isEmojiOnly?: boolean;
  sentAt: number;
}

export interface Room {
  id: string;
  code: string;
  session_id: string;
  host_profile_id: string;
  mode: GameMode;
  rules: RoomRules;
  status: RoomStatus;
  dealer_seat: SeatIndex;
  current_round: number;
  seats: (SeatPlayer | null)[];
  current_bids: Record<number, BidEntry>;
  current_tricks: Record<number, number>;
  rounds: RoundRecord[];
  team_names: { A: string; B: string };
  virtual_state?: VirtualState | null;
  last_message?: TableQuickMessage | null;
  winner: WinnerInfo | null;
  rematch_room_code: string | null;
  created_at: string;
  updated_at: string;
}

export interface PartnerChemistry {
  partnerId: string;
  partnerName: string;
  partnerAvatar: string;
  games: number;
  wins: number;
  losses: number;
  winRate: number;
}

export interface PlayerCareerStats {
  profileId: string;
  name: string;
  avatar: string;
  gamesPlayed: number;
  wins: number;
  losses: number;
  winRate: number;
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
  avgBid: number;
  totalBidsCount: number;
  currentStreak: number;
  bestPartner: PartnerChemistry | null;
  partnerRecords: PartnerChemistry[];
}
