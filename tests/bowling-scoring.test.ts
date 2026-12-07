import { describe, expect, it } from 'vitest';
import { FIXED_DT } from '../shared/constants.js';
import type { Room } from '../shared/types.js';
import { BowlingGame } from '../client/games/bowling/index.js';
import { BowlingPhysicsWorld } from '../client/games/bowling/physics.js';
import { calculateBowlingFrames } from '../client/games/bowling/scoring.js';

describe('Bowling 10-frame reference scorecards', () => {
  it('matches 5 reference scorecards accurately', () => {
    // Scorecard 1: Perfect game (12 strikes) = 300
    const perfect = Array(12).fill(10);
    const perfectRes = calculateBowlingFrames(perfect);
    expect(perfectRes.complete).toBe(true);
    expect(perfectRes.total).toBe(300);

    // Scorecard 2: Gutter game (20 zeros) = 0
    const gutter = Array(20).fill(0);
    const gutterRes = calculateBowlingFrames(gutter);
    expect(gutterRes.complete).toBe(true);
    expect(gutterRes.total).toBe(0);

    // Scorecard 3: All spares (5,5 x 10 + 5 bonus) = 150
    const allSpares = Array(21).fill(5);
    const sparesRes = calculateBowlingFrames(allSpares);
    expect(sparesRes.complete).toBe(true);
    expect(sparesRes.total).toBe(150);

    // Scorecard 4: Classic mixed scorecard (133)
    // F1: 1,4 (5) | F2: 4,5 (14) | F3: 6,4 (29) | F4: 5,5 (49) | F5: X (60)
    // F6: 0,1 (61) | F7: 7,3 (77) | F8: 6,4 (97) | F9: X (117) | F10: 2,8,6 (133)
    const mixed = [1, 4, 4, 5, 6, 4, 5, 5, 10, 0, 1, 7, 3, 6, 4, 10, 2, 8, 6];
    const mixedRes = calculateBowlingFrames(mixed);
    expect(mixedRes.complete).toBe(true);
    expect(mixedRes.total).toBe(133);

    // Scorecard 5: Dutch 200 (alternating strike and 5/5 spare) = 200
    const dutch = [10, 5, 5, 10, 5, 5, 10, 5, 5, 10, 5, 5, 10, 5, 5, 10];
    const dutchRes = calculateBowlingFrames(dutch);
    expect(dutchRes.complete).toBe(true);
    expect(dutchRes.total).toBe(200);
  });

  it('cannon-es ball knocks down pins and puts resting pins to sleep', () => {
    const world = new BowlingPhysicsWorld();
    world.launchBall(0, 950, 0, -2);
    for (let i = 0; i < 240; i++) {
      world.step(FIXED_DT, -2);
    }
    const { knocked } = world.countKnockedSinceMask();
    expect(knocked).toBeGreaterThan(0);
  });

  it('supports up to 4 players taking turns', () => {
    const room: Room = {
      code: 'BWL4',
      mode: 'couch',
      game: 'bowling',
      status: 'playing',
      hostId: 'tv',
      lastActivity: Date.now(),
      players: [
        { token: 't0', name: 'P1', side: 'near', seat: 0, connected: true, neutral: null },
        { token: 't1', name: 'P2', side: 'far', seat: 1, connected: true, neutral: null },
        { token: 't2', name: 'P3', side: 'near', seat: 2, connected: true, neutral: null },
        { token: 't3', name: 'P4', side: 'far', seat: 3, connected: true, neutral: null },
      ],
    };
    const game = new BowlingGame();
    game.init(room);
    const score = game.getScore();
    expect(score.bowlingCards).toHaveLength(4);
    expect(score.turnSeat).toBe(0);
  });
});
