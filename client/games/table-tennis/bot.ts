import { TABLE_TENNIS } from '../../../shared/constants.js';
import type { Difficulty } from '../../../shared/types.js';
import type { BallState, Vec3 } from './physics.js';

export class TableTennisBot {
  private difficulty: Difficulty;
  private reactionTimerMs = 0;
  private targetX = 0;
  private targetY = TABLE_TENNIS.TABLE_HEIGHT + 22;
  private aimOffset = 0;
  private lastBallDirZ = 0;
  private swingCooldownMs = 0;

  constructor(difficulty: Difficulty = 'medium') {
    this.difficulty = difficulty;
  }

  public setDifficulty(difficulty: Difficulty): void {
    this.difficulty = difficulty;
  }

  public reset(): void {
    this.reactionTimerMs = 0;
    this.targetX = 0;
    this.targetY = TABLE_TENNIS.TABLE_HEIGHT + 22;
    this.aimOffset = 0;
    this.lastBallDirZ = 0;
    this.swingCooldownMs = 0;
  }

  public update(
    dt: number,
    ball: BallState,
    paddlePos: Vec3
  ): { x: number; y: number; swingVel: Vec3 | null } {
    const cfg = TABLE_TENNIS.BOT[this.difficulty];
    this.swingCooldownMs = Math.max(0, this.swingCooldownMs - dt * 1000);

    const ballComingToBot = ball.active && ball.vel.z < -5;
    if (ballComingToBot && this.lastBallDirZ >= -5) {
      this.reactionTimerMs = cfg.reactionMs;
      this.aimOffset = (Math.random() * 2 - 1) * cfg.aimErrorCm;
    }
    this.lastBallDirZ = ball.vel.z;

    if (this.reactionTimerMs > 0) {
      this.reactionTimerMs = Math.max(0, this.reactionTimerMs - dt * 1000);
    }

    if (ballComingToBot && this.reactionTimerMs <= 0) {
      // Predict X & Y where ball reaches the bot's paddle plane (z = -142)
      const dz = paddlePos.z - ball.pos.z;
      const tArrive = Math.max(0, Math.min(1.2, dz / ball.vel.z));
      const predictedX = ball.pos.x + ball.vel.x * tArrive + this.aimOffset;
      const halfW = TABLE_TENNIS.TABLE_WIDTH / 2 + 12;
      this.targetX = Math.max(-halfW, Math.min(halfW, predictedX));
      this.targetY = Math.max(
        TABLE_TENNIS.TABLE_HEIGHT + 12,
        Math.min(TABLE_TENNIS.TABLE_HEIGHT + 52, ball.pos.y)
      );
    } else if (!ballComingToBot) {
      this.targetX = 0;
      this.targetY = TABLE_TENNIS.TABLE_HEIGHT + 22;
    }

    // Move paddle toward target capped at bot topSpeed
    const dx = this.targetX - paddlePos.x;
    const dy = this.targetY - paddlePos.y;
    const dist = Math.hypot(dx, dy);
    const maxStep = cfg.topSpeed * dt;
    let nextX = paddlePos.x;
    let nextY = paddlePos.y;
    if (dist > 0.001) {
      const scale = Math.min(1, maxStep / dist);
      nextX += dx * scale;
      nextY += dy * scale;
    }

    // Return hit when ball is in reach on far side and already bounced once (or is returnable)
    let swingVel: Vec3 | null = null;
    if (
      ball.active &&
      ball.lastHitBy === 'near' &&
      ball.bouncesFar >= 1 &&
      this.swingCooldownMs <= 0 &&
      Math.abs(ball.pos.z - paddlePos.z) <= 18 &&
      Math.hypot(ball.pos.x - nextX, ball.pos.y - nextY) <= 20
    ) {
      this.swingCooldownMs = 320;
      const aimX = (Math.random() * 2 - 1) * (TABLE_TENNIS.TABLE_WIDTH * 0.34);
      const returnSpeed =
        this.difficulty === 'hard' ? 540 : this.difficulty === 'medium' ? 450 : 370;
      swingVel = {
        x: (aimX - nextX) * 1.15,
        y: 215,
        z: returnSpeed,
      };
    }

    return { x: nextX, y: nextY, swingVel };
  }
}
