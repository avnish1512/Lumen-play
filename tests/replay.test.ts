import { describe, expect, it } from 'vitest';
import { MOTION } from '../shared/constants.js';
import type { MotionFrame } from '../shared/types.js';
import { MotionProcessor, replayMotionLog } from '../client/shared/motion.js';
import { tiltToMalletTarget } from '../client/games/air-hockey/physics.js';

describe('Motion replay & threshold tuning', () => {
  it('registers 10 of 10 deliberate swings exactly once and keeps still tilt within 3 degrees', () => {
    const neutral = { beta: 12, gamma: -4, alpha: 0 };
    const frames: MotionFrame[] = [];

    // 1 second of holding still (30 frames at 30 Hz) with tiny sensor noise < 1.5 deg
    for (let i = 0; i < 30; i++) {
      frames.push({
        t: i * 33.3,
        ax: 0.2 * Math.sin(i),
        ay: 0.1 * Math.cos(i),
        az: 0.15,
        beta: neutral.beta + 0.8 * Math.sin(i * 0.5),
        gamma: neutral.gamma + 0.9 * Math.cos(i * 0.4),
        alpha: 0,
      });
    }

    const stillReplay = replayMotionLog(frames, neutral);
    expect(stillReplay.swings).toHaveLength(0);
    for (const r of stillReplay.results) {
      expect(Math.abs(r.relativeBeta)).toBeLessThanOrEqual(MOTION.STILL_TILT_TOLERANCE_DEG);
      expect(Math.abs(r.relativeGamma)).toBeLessThanOrEqual(MOTION.STILL_TILT_TOLERANCE_DEG);
    }

    // 10 deliberate swings spaced 600 ms apart, each having two high-accel samples 33 ms apart
    // Cooldown (300 ms) ensures each deliberate swing fires exactly once!
    const swingFrames: MotionFrame[] = [];
    let t = 2000;
    for (let s = 0; s < 10; s++) {
      swingFrames.push({ t, ax: 16, ay: 8, az: 6, beta: 14, gamma: -2, alpha: 8 });
      swingFrames.push({ t: t + 33, ax: 14, ay: 5, az: 4, beta: 15, gamma: -1, alpha: 9 });
      swingFrames.push({ t: t + 200, ax: 1, ay: 0.5, az: 0.5, beta: 12, gamma: -4, alpha: 0 });
      t += 600;
    }

    const swingReplay = replayMotionLog(swingFrames, neutral);
    expect(swingReplay.swings).toHaveLength(10);
  });

  it('calibrates neutral pose after 1 second hold and maps tilt into Air Hockey mallet targets', () => {
    const proc = new MotionProcessor();
    proc.startCalibration(1000);

    for (let t = 1000; t <= 2050; t += 33) {
      proc.processFrame({
        t,
        ax: 0,
        ay: 0,
        az: 0,
        beta: 20,
        gamma: -10,
        alpha: 0,
      });
    }

    const neutral = proc.getNeutral();
    expect(neutral).not.toBeNull();
    expect(neutral!.beta).toBeCloseTo(20, 1);
    expect(neutral!.gamma).toBeCloseTo(-10, 1);

    // Tilt 20 degrees right from neutral -> moves mallet toward +X on near half
    const res = proc.processFrame({
      t: 2200,
      ax: 0,
      ay: 0,
      az: 0,
      beta: 20,
      gamma: 10,
      alpha: 0,
    });
    const target = tiltToMalletTarget(res.relativeBeta, res.relativeGamma, 'near');
    expect(target.x).toBeGreaterThan(25);
  });
});
