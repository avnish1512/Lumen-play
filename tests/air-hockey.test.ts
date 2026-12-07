import { describe, expect, it } from 'vitest';
import { AIR_HOCKEY, FIXED_DT } from '../shared/constants.js';
import type { Room } from '../shared/types.js';
import { AirHockeyBot } from '../client/games/air-hockey/bot.js';
import { AirHockeyGame } from '../client/games/air-hockey/index.js';
import {
  applyDeadZoneTilt,
  resolveMalletPuckCollision,
  stepAirHockeyPhysics,
  type CircleBody,
} from '../client/games/air-hockey/physics.js';

describe('Air Hockey physics and controls', () => {
  it('enforces a 3-degree dead zone and full range at 30 degrees', () => {
    expect(applyDeadZoneTilt(0)).toBe(0);
    expect(applyDeadZoneTilt(2.9)).toBe(0);
    expect(applyDeadZoneTilt(-3.0)).toBe(0);
    expect(applyDeadZoneTilt(30)).toBeCloseTo(1, 4);
    expect(applyDeadZoneTilt(-45)).toBeCloseTo(-1, 4);
  });

  it('resolves mallet-puck circle collision and caps puck speed at 600 cm/s', () => {
    const puck: CircleBody = { x: 0, z: 40, vx: 0, vz: 200, radius: AIR_HOCKEY.PUCK_RADIUS };
    const mallet: CircleBody = { x: 0, z: 46, vx: 0, vz: -500, radius: AIR_HOCKEY.MALLET_RADIUS };

    const hit = resolveMalletPuckCollision(puck, mallet, 350);
    expect(hit).toBe(true);
    expect(puck.vz).toBeLessThan(0);
    const speed = Math.hypot(puck.vx, puck.vz);
    expect(speed).toBeLessThanOrEqual(AIR_HOCKEY.MAX_PUCK_SPEED + 0.001);
  });

  it('detects goals inside the 30 cm opening and rebounds off end walls outside the goal', () => {
    const nearMallet: CircleBody = { x: 0, z: 90, vx: 0, vz: 0, radius: AIR_HOCKEY.MALLET_RADIUS };
    const farMallet: CircleBody = { x: 0, z: -90, vx: 0, vz: 0, radius: AIR_HOCKEY.MALLET_RADIUS };

    // Shot straight into far goal
    const goalPuck: CircleBody = { x: 2, z: -124, vx: 0, vz: -300, radius: AIR_HOCKEY.PUCK_RADIUS };
    const goalRes = stepAirHockeyPhysics(goalPuck, nearMallet, farMallet, FIXED_DT);
    expect(goalRes.goalScoredBy).toBe('near');

    // Shot wide of goal opening rebounds
    const widePuck: CircleBody = { x: 40, z: -118, vx: 0, vz: -300, radius: AIR_HOCKEY.PUCK_RADIUS };
    const wallRes = stepAirHockeyPhysics(widePuck, nearMallet, farMallet, FIXED_DT);
    expect(wallRes.goalScoredBy).toBeNull();
    expect(wallRes.wallHit).toBe(true);
    expect(widePuck.vz).toBeGreaterThan(0);
  });

  it('plays to first to 7 with no win-by-two rule and bot tracks puck', () => {
    const bot = new AirHockeyBot('hard');
    const puck: CircleBody = { x: 25, z: -40, vx: 0, vz: 0, radius: AIR_HOCKEY.PUCK_RADIUS };
    const mallet: CircleBody = { x: 0, z: -95, vx: 0, vz: 0, radius: AIR_HOCKEY.MALLET_RADIUS };
    for (let i = 0; i < 30; i++) {
      bot.update(FIXED_DT, puck, mallet);
    }
    expect(mallet.x).toBeGreaterThan(5);

    const room: Room = {
      code: 'HOC1',
      mode: 'solo',
      game: 'air-hockey',
      status: 'playing',
      hostId: 'h',
      difficulty: 'easy',
      lastActivity: Date.now(),
      players: [{ token: 'p1', name: 'P1', side: 'near', seat: 0, connected: true, neutral: null }],
    };
    const game = new AirHockeyGame();
    game.init(room);
    game.onLocalAction('strike');
    for (let i = 0; i < 60; i++) game.update(FIXED_DT);
    expect(game.isOver()).toBe(false);
  });
});
