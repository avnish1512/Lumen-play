export type Mode = 'solo' | 'couch' | 'online';
export type GameId = 'table-tennis' | 'air-hockey' | 'bowling';
export type Difficulty = 'easy' | 'medium' | 'hard';
export type RoomStatus = 'lobby' | 'playing' | 'paused' | 'ended';
export type PlayerSide = 'near' | 'far';

export interface NeutralPose {
  beta: number;
  gamma: number;
  alpha?: number;
}

export interface Player {
  token: string;
  name: string;
  side: PlayerSide;
  seat: number;
  connected: boolean;
  ready?: boolean;
  isHost?: boolean;
  isBot?: boolean;
  neutral: NeutralPose | null;
}

export interface Room {
  code: string;
  mode: Mode;
  game: GameId;
  status: RoomStatus;
  hostId: string;
  players: Player[];
  lastActivity: number;
  difficulty?: Difficulty;
  pauseReason?: string;
  pauseDeadline?: number;
}

export interface MotionFrame {
  t: number;
  ax: number;
  ay: number;
  az: number;
  beta: number;
  gamma: number;
  alpha?: number;
}

export interface Swing {
  t: number;
  speed: number;
  yaw: number;
  face: number;
  spin?: number;
}

export type TouchAction = 'forehand' | 'backhand' | 'lob' | 'move' | 'strike' | 'throw' | 'serve';

export interface Touch {
  t: number;
  action: TouchAction;
  x?: number;
  y?: number;
  power?: number;
  curve?: number;
}

export interface BowlingFrameScore {
  rolls: number[];
  cumulative: number | null;
  isStrike: boolean;
  isSpare: boolean;
}

export interface BowlingPlayerScore {
  seat: number;
  name: string;
  frames: BowlingFrameScore[];
  total: number;
}

export interface Score {
  points: number[];
  server?: PlayerSide;
  turnSeat?: number;
  frame?: number;
  rollInFrame?: number;
  deuce?: boolean;
  winner?: number | null;
  winnerName?: string;
  bowlingCards?: BowlingPlayerScore[];
  statusText?: string;
}

export interface RoomCreatePayload {
  mode: Mode;
  game: GameId;
  hostName?: string;
  difficulty?: Difficulty;
  hostPlays?: boolean;
}

export interface RoomCreateAck {
  ok: boolean;
  code?: string;
  token?: string;
  room?: Room;
  error?: string;
}

export interface RoomJoinPayload {
  code: string;
  token?: string;
  name: string;
}

export interface RoomJoinAck {
  ok: boolean;
  seat?: number;
  token?: string;
  side?: PlayerSide;
  room?: Room;
  error?: string;
}

export interface ClockPingPayload {
  clientTime: number;
  serverTime?: number;
}

export interface MatchStartPayload {
  code: string;
  firstServer?: PlayerSide;
  turnSeat?: number;
  difficulty?: Difficulty;
}
