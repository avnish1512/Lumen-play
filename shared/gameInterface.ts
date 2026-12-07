import type { Scene } from 'three';
import type {
  Difficulty,
  GameId,
  Mode,
  MotionFrame,
  Player,
  PlayerSide,
  Room,
  Score,
  Swing,
  Touch,
} from './types.js';

export interface PlayerVisualState {
  seat: number;
  side: PlayerSide;
  x: number;
  z: number;
  faceTiltDeg: number;
  lastSwingTime: number;
  lastSwingYaw: number;
  isWaiting?: boolean;
}

export interface GameVisualSnapshot {
  players: PlayerVisualState[];
  lastScorer: PlayerSide | null;
  lastScoreSeq: number;
  rallyState: string;
}

export type GameAudioEvent =
  | { type: 'hit'; intensity?: number }
  | { type: 'bounce'; intensity?: number }
  | { type: 'score'; side?: 'near' | 'far' }
  | { type: 'win' }
  | { type: 'strike' }
  | { type: 'pins'; count: number }
  | { type: 'roll' }
  | { type: 'fault' };

export interface GameCallbacks {
  onScore?: (score: Score) => void;
  onAudio?: (event: GameAudioEvent) => void;
  onVibrate?: (pattern: number | number[]) => void;
  onStatusMessage?: (text: string) => void;
}

export interface LumenGame {
  id: GameId;
  minPlayers: number;
  maxPlayers: number;
  modes: Array<Mode>;
  init(room: Room, callbacks?: GameCallbacks): void;
  onMotion(player: Player, frame: MotionFrame): void;
  onSwing(player: Player, swing: Swing): void;
  onTouch(player: Player, touch: Touch): void;
  update(dt: number): void; // fixed 60 Hz step
  render(scene: Scene): void;
  isOver(): boolean;
  getScore(): Score;
  reset(difficulty?: Difficulty): void;
  dispose?(scene: Scene): void;
  // Optional local desktop input (mouse/keyboard) for solo & online host play
  onLocalPointer?(nx: number, ny: number, pressed?: boolean): void;
  onLocalAction?(action: Touch['action']): void;
  getVisualSnapshot?(): GameVisualSnapshot;
}
