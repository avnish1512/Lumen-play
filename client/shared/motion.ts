import { MOTION } from '../../shared/constants.js';
import type { MotionFrame, NeutralPose, Swing } from '../../shared/types.js';

export function wrapAngleDiff(angle: number, reference: number): number {
  let diff = angle - reference;
  while (diff > 180) diff -= 360;
  while (diff < -180) diff += 360;
  return diff;
}

export function clamp(val: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, val));
}

export function computeAccelMagnitude(frame: Pick<MotionFrame, 'ax' | 'ay' | 'az'>): number {
  return Math.hypot(frame.ax, frame.ay, frame.az);
}

export interface MotionProcessorConfig {
  accelThreshold?: number;
  cooldownMs?: number;
  calibrationHoldMs?: number;
}

export interface MotionProcessResult {
  swing: Swing | null;
  relativeBeta: number;
  relativeGamma: number;
  relativeAlpha: number;
  accelMagnitude: number;
  calibrated: boolean;
}

/**
 * Stateful motion processor that handles neutral-pose calibration,
 * relative tilt extraction, and swing detection with cooldown.
 * Works identically on live phone streams and offline replay logs.
 */
export class MotionProcessor {
  private neutral: NeutralPose | null = null;
  private lastSwingTime = -Infinity;
  private calibrationSamples: NeutralPose[] = [];
  private calibrationStartTime: number | null = null;

  private readonly accelThreshold: number;
  private readonly cooldownMs: number;
  private readonly calibrationHoldMs: number;

  constructor(config?: MotionProcessorConfig) {
    this.accelThreshold = config?.accelThreshold ?? MOTION.SWING_ACCEL_THRESHOLD;
    this.cooldownMs = config?.cooldownMs ?? MOTION.SWING_COOLDOWN_MS;
    this.calibrationHoldMs = config?.calibrationHoldMs ?? MOTION.CALIBRATION_HOLD_MS;
  }

  public getNeutral(): NeutralPose | null {
    return this.neutral;
  }

  public setNeutral(pose: NeutralPose): void {
    this.neutral = { ...pose };
    this.calibrationSamples = [];
    this.calibrationStartTime = null;
  }

  public startCalibration(now = Date.now()): void {
    this.neutral = null;
    this.calibrationSamples = [];
    this.calibrationStartTime = now;
  }

  public getCalibrationProgress(now = Date.now()): number {
    if (this.neutral) return 1;
    if (this.calibrationStartTime === null) return 0;
    return clamp((now - this.calibrationStartTime) / this.calibrationHoldMs, 0, 1);
  }

  public processFrame(frame: MotionFrame): MotionProcessResult {
    if (!this.neutral && this.calibrationStartTime !== null) {
      this.calibrationSamples.push({
        beta: frame.beta,
        gamma: frame.gamma,
        alpha: frame.alpha ?? 0,
      });

      if (frame.t - this.calibrationStartTime >= this.calibrationHoldMs && this.calibrationSamples.length > 0) {
        const count = this.calibrationSamples.length;
        const avgBeta = this.calibrationSamples.reduce((s, p) => s + p.beta, 0) / count;
        const avgGamma = this.calibrationSamples.reduce((s, p) => s + p.gamma, 0) / count;
        const avgAlpha = this.calibrationSamples.reduce((s, p) => s + (p.alpha ?? 0), 0) / count;
        this.neutral = { beta: avgBeta, gamma: avgGamma, alpha: avgAlpha };
      }
    }

    const ref = this.neutral ?? { beta: 0, gamma: 0, alpha: 0 };
    const relativeBeta = wrapAngleDiff(frame.beta, ref.beta);
    const relativeGamma = wrapAngleDiff(frame.gamma, ref.gamma);
    const relativeAlpha = wrapAngleDiff(frame.alpha ?? 0, ref.alpha ?? 0);
    const accelMagnitude = computeAccelMagnitude(frame);

    let swing: Swing | null = null;
    if (
      accelMagnitude >= this.accelThreshold &&
      frame.t - this.lastSwingTime >= this.cooldownMs
    ) {
      this.lastSwingTime = frame.t;
      const sidespin = clamp(relativeGamma, -MOTION.SIDESPIN_CAP_DEG, MOTION.SIDESPIN_CAP_DEG);
      swing = {
        t: frame.t,
        speed: accelMagnitude,
        yaw: relativeAlpha !== 0 ? relativeAlpha : relativeGamma,
        face: relativeBeta,
        spin: sidespin,
      };
    }

    return {
      swing,
      relativeBeta,
      relativeGamma,
      relativeAlpha,
      accelMagnitude,
      calibrated: this.neutral !== null,
    };
  }
}

export function replayMotionLog(
  frames: MotionFrame[],
  neutral: NeutralPose,
  config?: MotionProcessorConfig
): { swings: Swing[]; results: MotionProcessResult[] } {
  const processor = new MotionProcessor(config);
  processor.setNeutral(neutral);
  const swings: Swing[] = [];
  const results: MotionProcessResult[] = [];

  for (const frame of frames) {
    const res = processor.processFrame(frame);
    results.push(res);
    if (res.swing) {
      swings.push(res.swing);
    }
  }

  return { swings, results };
}
