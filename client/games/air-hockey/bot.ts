import { AIR_HOCKEY } from '../../../shared/constants.js';
import type { Difficulty } from '../../../shared/types.js';
import { clamp } from '../../shared/motion.js';
import type { CircleBody } from './physics.js';

export class AirHockeyBot {
  private difficulty: Difficulty;
  private reactionTimerMs = 0;
  private targetX = 0;
  private targetZ = -AIR_HOCKEY.TABLE_LENGTH / 2 + 24;

  constructor(difficulty: Difficulty = 'medium') {
    this.difficulty = difficulty;
  }

  public setDifficulty(difficulty: Difficulty): void {
    this.difficulty = difficulty;
  }

  public reset(): void {
    this.reactionTimerMs = 0;
    this.targetX = 0;
    this.targetZ = -AIR_HOCKEY.TABLE_LENGTH / 2 + 24;
  }

  public update(dt: number, puck: CircleBody, mallet: CircleBody): void {
    const cfg = AIR_HOCKEY.BOT[this.difficulty];
    this.reactionTimerMs -= dt * 1000;

    if (this.reactionTimerMs <= 0) {
      this.reactionTimerMs = cfg.reactionMs;
      const halfW = AIR_HOCKEY.TABLE_WIDTH / 2 - AIR_HOCKEY.MALLET_RADIUS - 3;
      const halfL = AIR_HOCKEY.TABLE_LENGTH / 2 - AIR_HOCKEY.MALLET_RADIUS - 3;
      const minCenter = AIR_HOCKEY.MALLET_RADIUS + 4;

      if (puck.z < 5) {
        // Puck is on bot's half — chase or strike behind it toward near goal
        if (puck.z > mallet.z) {
          this.targetX = clamp(puck.x, -halfW, halfW);
          this.targetZ = clamp(puck.z - 2, -halfL, -minCenter);
        } else {
          // Get behind the puck first
          const offset = puck.x >= 0 ? -14 : 14;
          this.targetX = clamp(puck.x + offset, -halfW, halfW);
          this.targetZ = clamp(puck.z - 18, -halfL, -minCenter);
        }
      } else {
        // Guard the goal opening
        this.targetX = clamp(puck.x * 0.45, -18, 18);
        this.targetZ = -halfL + 16;
      }
    }

    const dx = this.targetX - mallet.x;
    const dz = this.targetZ - mallet.z;
    const dist = Math.hypot(dx, dz);
    const maxStep = cfg.topSpeed * dt;

    if (dist > 0.01) {
      const move = Math.min(dist, maxStep);
      const nx = dx / dist;
      const nz = dz / dist;
      mallet.vx = (nx * move) / dt;
      mallet.vz = (nz * move) / dt;
      mallet.x += nx * move;
      mallet.z += nz * move;
    } else {
      mallet.vx = 0;
      mallet.vz = 0;
    }
  }
}
