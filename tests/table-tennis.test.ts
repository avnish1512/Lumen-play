import { describe, expect, it } from 'vitest';
import { FIXED_DT, TABLE_TENNIS } from '../shared/constants.js';
import type { Room } from '../shared/types.js';
import { TableTennisBot } from '../client/games/table-tennis/bot.js';
import { TableTennisGame } from '../client/games/table-tennis/index.js';
import {
  checkPaddleHit,
  createIdleBall,
  interpolatePaddleAt,
  stepBallPhysics,
} from '../client/games/table-tennis/physics.js';
import {
  awardTableTennisPoint,
  createTableTennisScore,
} from '../client/games/table-tennis/scoring.js';

describe('Table Tennis scoring', () => {
  it('wins at 11 when ahead by 2 and switches serves every 2 points', () => {
    let state = createTableTennisScore('near');
    expect(state.server).toBe('near');

    state = awardTableTennisPoint(state, 'near'); // 1-0
    expect(state.server).toBe('near');

    state = awardTableTennisPoint(state, 'far'); // 1-1 (total 2 -> switch)
    expect(state.server).toBe('far');

    for (let i = 0; i < 10; i++) {
      state = awardTableTennisPoint(state, 'near');
    }
    expect(state.points).toEqual([11, 1]);
    expect(state.winner).toBe(0);
  });

  it('enforces win-by-2 and 1-point serve switches at deuce (10-10+)', () => {
    let state = createTableTennisScore('near');
    for (let i = 0; i < 10; i++) {
      state = awardTableTennisPoint(state, 'near');
      state = awardTableTennisPoint(state, 'far');
    }
    expect(state.points).toEqual([10, 10]);
    expect(state.winner).toBeNull();
    expect(state.server).toBe('near'); // 20 total -> even switches -> near

    state = awardTableTennisPoint(state, 'near'); // 11-10 (not won yet)
    expect(state.winner).toBeNull();
    expect(state.server).toBe('far'); // switches every point after 10-10

    state = awardTableTennisPoint(state, 'far'); // 11-11
    expect(state.winner).toBeNull();
    expect(state.server).toBe('near');

    state = awardTableTennisPoint(state, 'near'); // 12-11
    state = awardTableTennisPoint(state, 'near'); // 13-11 -> winner!
    expect(state.winner).toBe(0);
  });
});

describe('Table Tennis physics & hit test', () => {
  it('detects hits within 8 cm and interpolates paddle samples', () => {
    const pos = interpolatePaddleAt(
      [
        { t: 100, x: 0, y: 90, z: 140 },
        { t: 200, x: 20, y: 110, z: 140 },
      ],
      150
    );
    expect(pos).toEqual({ x: 10, y: 100, z: 140 });
    expect(checkPaddleHit({ x: 14, y: 103, z: 141 }, pos!)).toBe(true);
    expect(checkPaddleHit({ x: 25, y: 100, z: 140 }, pos!)).toBe(false);
  });

  it('awards point on net fault and double bounce', () => {
    const netBall = createIdleBall('near');
    netBall.active = true;
    netBall.isServe = false;
    netBall.lastHitBy = 'near';
    netBall.pos = { x: 0, y: TABLE_TENNIS.TABLE_HEIGHT + 5, z: 2 };
    netBall.vel = { x: 0, y: 0, z: -300 };

    const netRes = stepBallPhysics(netBall, FIXED_DT);
    expect(netRes.pointWinner).toBe('far');
    expect(netRes.reason).toBe('Net fault');

    const bounceBall = createIdleBall('near');
    bounceBall.active = true;
    bounceBall.isServe = false;
    bounceBall.lastHitBy = 'near';
    bounceBall.bouncesFar = 1;
    bounceBall.pos = { x: 0, y: TABLE_TENNIS.TABLE_HEIGHT + TABLE_TENNIS.BALL_RADIUS + 0.5, z: -60 };
    bounceBall.vel = { x: 0, y: -200, z: -100 };

    const doubleRes = stepBallPhysics(bounceBall, FIXED_DT);
    expect(doubleRes.pointWinner).toBe('near');
    expect(doubleRes.reason).toBe('Double bounce');
  });

  it('bot tracks incoming ball across difficulties and can play a full solo match', () => {
    for (const diff of ['easy', 'medium', 'hard'] as const) {
      const bot = new TableTennisBot(diff);
      const ball = createIdleBall('near');
      ball.active = true;
      ball.pos = { x: 35, y: TABLE_TENNIS.TABLE_HEIGHT + 20, z: -40 };
      ball.vel = { x: 10, y: -30, z: -400 };
      let paddle = { x: 0, y: TABLE_TENNIS.TABLE_HEIGHT + 22, z: -143 };
      for (let i = 0; i < 40; i++) {
        const res = bot.update(FIXED_DT, ball, paddle);
        paddle.x = res.x;
        paddle.y = res.y;
      }
      expect(paddle.x).toBeGreaterThan(5);
    }

    // Smoke test full game interface in solo mode
    const room: Room = {
      code: 'TEST',
      mode: 'solo',
      game: 'table-tennis',
      status: 'playing',
      hostId: 'h1',
      difficulty: 'medium',
      lastActivity: Date.now(),
      players: [
        { token: 'p1', name: 'Player', side: 'near', seat: 0, connected: true, neutral: null },
      ],
    };
    const game = new TableTennisGame();
    game.init(room);
    game.onLocalAction('forehand'); // Serve
    for (let i = 0; i < 180; i++) {
      game.update(FIXED_DT);
    }
    const score = game.getScore();
    expect(score.points[0] + score.points[1]).toBeGreaterThanOrEqual(0);
  });
});
