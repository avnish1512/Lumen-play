import { BOWLING } from '../../../shared/constants.js';
import type { Difficulty } from '../../../shared/types.js';

export class BowlingBot {
  private difficulty: Difficulty;

  constructor(difficulty: Difficulty = 'medium') {
    this.difficulty = difficulty;
  }

  public setDifficulty(difficulty: Difficulty): void {
    this.difficulty = difficulty;
  }

  public planThrow(
    standingMask: boolean[],
    pinPositions: Array<{ x: number; z: number }>
  ): { xCm: number; speedCm: number; aimAngleDeg: number; spin: number } {
    const spread = BOWLING.BOT[this.difficulty].aimSpreadDeg;

    // Pick center of standing pins (preferring head pin if standing)
    let targetX = 0;
    if (standingMask[0]) {
      targetX = 4; // slight pocket offset
    } else {
      const standingIndices = standingMask
        .map((s, idx) => (s ? idx : -1))
        .filter((idx) => idx >= 0);
      if (standingIndices.length > 0) {
        const sumX = standingIndices.reduce((acc, idx) => acc + pinPositions[idx].x, 0);
        targetX = sumX / standingIndices.length;
      }
    }

    const startX = Math.max(-32, Math.min(32, targetX * 0.45));
    const dx = targetX - startX;
    const dz = 1744; // distance from startZ to pinDeckZ
    const idealAngle = (Math.atan2(dx, dz) * 180) / Math.PI;
    const jitter = (Math.random() * 2 - 1) * spread;
    const speedBase = this.difficulty === 'hard' ? 920 : this.difficulty === 'medium' ? 840 : 760;

    return {
      xCm: startX,
      speedCm: speedBase + (Math.random() * 80 - 40),
      aimAngleDeg: idealAngle + jitter,
      spin: this.difficulty === 'hard' ? -4.5 : -2.0,
    };
  }
}
