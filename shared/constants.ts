import type { Difficulty, GameId } from './types.js';

export const ROOM_CODE_LENGTH = 4;
// Skips 0, O, 1, and I to avoid visual ambiguity
export const ROOM_CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

export const ROOM_IDLE_EXPIRY_MS = 10 * 60 * 1000; // 10 minutes
export const REJOIN_WINDOW_MS = 30 * 1000; // 30 seconds
export const CLOCK_PING_INTERVAL_MS = 2000; // 2 seconds
export const PING_WARNING_MS = 250;
export const INTERPOLATION_DELAY_MS = 100;

export const FIXED_DT = 1 / 60;

export const MOTION = {
  SAMPLE_HZ: 30,
  SAMPLE_INTERVAL_MS: 1000 / 30,
  SWING_ACCEL_THRESHOLD: 12, // m/s^2
  SWING_COOLDOWN_MS: 300,
  CALIBRATION_HOLD_MS: 1000,
  SIDESPIN_CAP_DEG: 15,
  FOOTWORK_FULL_WIDTH_DEG: 30,
  STILL_TILT_TOLERANCE_DEG: 3,
} as const;

export const TABLE_TENNIS = {
  TABLE_LENGTH: 274, // cm (Z axis: -137 to +137)
  TABLE_WIDTH: 152.5, // cm (X axis: -76.25 to +76.25)
  TABLE_HEIGHT: 76, // cm above floor
  NET_HEIGHT: 15.25, // cm above table
  BALL_DIAMETER: 4, // cm
  BALL_RADIUS: 2, // cm
  PADDLE_RADIUS: 8, // cm hit test tolerance
  GRAVITY: 981, // cm/s^2
  TABLE_BOUNCE_FACTOR: 0.9,
  PADDLE_BOUNCE_BASE: 0.85,
  AIR_DRAG: 0.0025, // per frame drag
  MAX_SWING_SPEED: 38, // m/s cap for hit power
  MIN_BALL_SPEED: 220, // cm/s
  MAX_BALL_SPEED: 680, // cm/s
  SERVE_HOLD_MS: 500,
  WIN_SCORE: 11,
  WIN_BY: 2,
  SERVES_PER_TURN: 2,
  DEUCE_SCORE: 10,
  BOT: {
    easy: { topSpeed: 180, reactionMs: 300, aimErrorCm: 15 },
    medium: { topSpeed: 250, reactionMs: 200, aimErrorCm: 8 },
    hard: { topSpeed: 340, reactionMs: 120, aimErrorCm: 3 },
  } as Record<Difficulty, { topSpeed: number; reactionMs: number; aimErrorCm: number }>,
} as const;

export const AIR_HOCKEY = {
  TABLE_LENGTH: 240, // cm (Z axis: -120 to +120)
  TABLE_WIDTH: 120, // cm (X axis: -60 to +60)
  PUCK_DIAMETER: 7.6, // cm
  PUCK_RADIUS: 3.8, // cm
  MALLET_RADIUS: 5.5, // cm
  GOAL_WIDTH: 30, // cm opening
  DEAD_ZONE_DEG: 3,
  FULL_RANGE_DEG: 30,
  MAX_PUCK_SPEED: 600, // cm/s
  FRICTION: 0.994, // slight air cushion drag per 60Hz frame
  WALL_RESTITUTION: 0.92,
  MALLET_RESTITUTION: 0.95,
  WIN_SCORE: 7,
  BOT: {
    easy: { topSpeed: 300, reactionMs: 250 },
    medium: { topSpeed: 450, reactionMs: 150 },
    hard: { topSpeed: 600, reactionMs: 80 },
  } as Record<Difficulty, { topSpeed: number; reactionMs: number }>,
} as const;

export const BOWLING = {
  LANE_LENGTH: 1829, // cm (18.29 m)
  LANE_WIDTH: 105, // cm
  PIN_HEIGHT: 38.1, // cm
  PIN_RADIUS: 6.0, // cm
  BALL_DIAMETER: 21.6, // cm
  BALL_RADIUS: 10.8, // cm
  PIN_COUNT: 10,
  FRAMES: 10,
  MIN_THROW_SPEED: 450, // cm/s
  MAX_THROW_SPEED: 1150, // cm/s
  SLEEP_SPEED_THRESHOLD: 6, // cm/s
  SLEEP_ANGULAR_THRESHOLD: 0.35, // rad/s
  SETTLE_MAX_SECONDS: 4.5,
  MAX_PLAYERS: 4,
  BOT: {
    easy: { aimSpreadDeg: 6.0 },
    medium: { aimSpreadDeg: 3.0 },
    hard: { aimSpreadDeg: 1.5 },
  } as Record<Difficulty, { aimSpreadDeg: number }>,
} as const;

export const GAME_META: Record<
  GameId,
  {
    id: GameId;
    title: string;
    subtitle: string;
    minPlayers: number;
    maxPlayers: number;
    scoreLabel: string;
    accentColor: string;
    controlsHint: string;
  }
> = {
  'table-tennis': {
    id: 'table-tennis',
    title: 'Table Tennis',
    subtitle: 'Rallies to 11 · Win by 2',
    minPlayers: 1,
    maxPlayers: 2,
    scoreLabel: 'First to 11',
    accentColor: '#00f0ff',
    controlsHint: 'Swing to hit · Tilt to aim & loft',
  },
  'air-hockey': {
    id: 'air-hockey',
    title: 'Air Hockey',
    subtitle: 'Live play to 7 · Fast strikes',
    minPlayers: 1,
    maxPlayers: 2,
    scoreLabel: 'First to 7',
    accentColor: '#ff2bd6',
    controlsHint: 'Tilt to glide · Quick push to strike',
  },
  bowling: {
    id: 'bowling',
    title: 'Bowling',
    subtitle: '10 frames · Up to 4 players',
    minPlayers: 1,
    maxPlayers: 4,
    scoreLabel: '10 Frames',
    accentColor: '#7b61ff',
    controlsHint: 'Hold still · Flick forward · Twist wrist to curve',
  },
};

export const RATE_LIMITS = {
  ROOM_CREATE_MAX_PER_MIN: 20,
  MESSAGE_MAX_PER_SEC: 90,
} as const;
