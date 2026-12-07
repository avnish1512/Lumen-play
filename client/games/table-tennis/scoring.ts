import { TABLE_TENNIS } from '../../../shared/constants.js';
import type { PlayerSide, Score } from '../../../shared/types.js';

export interface TableTennisScoreState {
  points: [number, number]; // [near, far]
  server: PlayerSide;
  initialServer: PlayerSide;
  winner: number | null; // 0 = near, 1 = far
}

export function createTableTennisScore(initialServer: PlayerSide = 'near'): TableTennisScoreState {
  return {
    points: [0, 0],
    server: initialServer,
    initialServer,
    winner: null,
  };
}

export function computeCurrentServer(
  points: [number, number],
  initialServer: PlayerSide
): PlayerSide {
  const total = points[0] + points[1];
  const isDeucePhase =
    points[0] >= TABLE_TENNIS.DEUCE_SCORE && points[1] >= TABLE_TENNIS.DEUCE_SCORE;

  let switches: number;
  if (!isDeucePhase) {
    switches = Math.floor(total / TABLE_TENNIS.SERVES_PER_TURN);
  } else {
    const preDeuceTotal = TABLE_TENNIS.DEUCE_SCORE * 2;
    const preDeuceSwitches = Math.floor(preDeuceTotal / TABLE_TENNIS.SERVES_PER_TURN);
    const deucePoints = total - preDeuceTotal;
    switches = preDeuceSwitches + deucePoints;
  }

  const flip = switches % 2 === 1;
  if (!flip) return initialServer;
  return initialServer === 'near' ? 'far' : 'near';
}

export function awardTableTennisPoint(
  state: TableTennisScoreState,
  scorerSide: PlayerSide
): TableTennisScoreState {
  if (state.winner !== null) return state;

  const idx = scorerSide === 'near' ? 0 : 1;
  const nextPoints: [number, number] = [state.points[0], state.points[1]];
  nextPoints[idx] += 1;

  const p0 = nextPoints[0];
  const p1 = nextPoints[1];
  let winner: number | null = null;

  if (p0 >= TABLE_TENNIS.WIN_SCORE && p0 - p1 >= TABLE_TENNIS.WIN_BY) {
    winner = 0;
  } else if (p1 >= TABLE_TENNIS.WIN_SCORE && p1 - p0 >= TABLE_TENNIS.WIN_BY) {
    winner = 1;
  }

  return {
    points: nextPoints,
    server: computeCurrentServer(nextPoints, state.initialServer),
    initialServer: state.initialServer,
    winner,
  };
}

export function toTableTennisScore(state: TableTennisScoreState, statusText?: string): Score {
  const deuce =
    state.points[0] >= TABLE_TENNIS.DEUCE_SCORE &&
    state.points[1] >= TABLE_TENNIS.DEUCE_SCORE;

  return {
    points: [state.points[0], state.points[1]],
    server: state.server,
    deuce,
    winner: state.winner,
    statusText,
  };
}
