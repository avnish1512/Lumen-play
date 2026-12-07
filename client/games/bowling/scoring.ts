import { BOWLING } from '../../../shared/constants.js';
import type { BowlingFrameScore, BowlingPlayerScore } from '../../../shared/types.js';

export interface BowlingCardState {
  seat: number;
  name: string;
  rolls: number[]; // flat list of pins knocked down per roll
}

export function createBowlingCard(seat: number, name: string): BowlingCardState {
  return { seat, name, rolls: [] };
}

/**
 * Pure reference-accurate 10-frame bowling scorecard calculator.
 */
export function calculateBowlingFrames(rolls: number[]): {
  frames: BowlingFrameScore[];
  total: number;
  complete: boolean;
  currentFrame: number; // 1..10
  rollInFrame: number; // 1..3
  remainingPins: number;
} {
  const frames: BowlingFrameScore[] = [];
  let idx = 0;
  let runningTotal = 0;

  for (let f = 0; f < BOWLING.FRAMES; f++) {
    if (f < 9) {
      const r1 = rolls[idx];
      if (r1 === undefined) {
        frames.push({ rolls: [], cumulative: null, isStrike: false, isSpare: false });
        continue;
      }
      if (r1 === 10) {
        const b1 = rolls[idx + 1];
        const b2 = rolls[idx + 2];
        const canScore = b1 !== undefined && b2 !== undefined;
        if (canScore) runningTotal += 10 + b1 + b2;
        frames.push({
          rolls: [10],
          cumulative: canScore ? runningTotal : null,
          isStrike: true,
          isSpare: false,
        });
        idx += 1;
      } else {
        const r2 = rolls[idx + 1];
        if (r2 === undefined) {
          frames.push({ rolls: [r1], cumulative: null, isStrike: false, isSpare: false });
          idx += 1;
          continue;
        }
        const sum = r1 + r2;
        const isSpare = sum === 10;
        if (isSpare) {
          const b1 = rolls[idx + 2];
          const canScore = b1 !== undefined;
          if (canScore) runningTotal += 10 + b1;
          frames.push({
            rolls: [r1, r2],
            cumulative: canScore ? runningTotal : null,
            isStrike: false,
            isSpare: true,
          });
        } else {
          runningTotal += sum;
          frames.push({
            rolls: [r1, r2],
            cumulative: runningTotal,
            isStrike: false,
            isSpare: false,
          });
        }
        idx += 2;
      }
    } else {
      // 10th frame
      const r1 = rolls[idx];
      const r2 = rolls[idx + 1];
      const r3 = rolls[idx + 2];
      if (r1 === undefined) {
        frames.push({ rolls: [], cumulative: null, isStrike: false, isSpare: false });
        continue;
      }
      const frameRolls: number[] = [r1];
      if (r2 !== undefined) frameRolls.push(r2);
      if (r3 !== undefined) frameRolls.push(r3);

      const isStrike = r1 === 10;
      const isSpare = !isStrike && r2 !== undefined && r1 + r2 === 10;
      const needsThird = isStrike || isSpare;

      const isDone = needsThird ? r3 !== undefined : r2 !== undefined;
      if (isDone) {
        runningTotal += (r1 ?? 0) + (r2 ?? 0) + (r3 ?? 0);
      }

      frames.push({
        rolls: frameRolls,
        cumulative: isDone ? runningTotal : null,
        isStrike,
        isSpare,
      });
    }
  }

  // Determine current frame, rollInFrame, and whether player is done
  let cursor = 0;
  let currentFrame = 1;
  let rollInFrame = 1;
  let remainingPins = 10;
  let complete = false;

  for (let f = 1; f <= 10; f++) {
    if (f < 10) {
      const r1 = rolls[cursor];
      if (r1 === undefined) {
        currentFrame = f;
        rollInFrame = 1;
        remainingPins = 10;
        break;
      }
      if (r1 === 10) {
        cursor += 1;
        continue;
      }
      const r2 = rolls[cursor + 1];
      if (r2 === undefined) {
        currentFrame = f;
        rollInFrame = 2;
        remainingPins = 10 - r1;
        break;
      }
      cursor += 2;
    } else {
      const r1 = rolls[cursor];
      const r2 = rolls[cursor + 1];
      const r3 = rolls[cursor + 2];
      currentFrame = 10;

      if (r1 === undefined) {
        rollInFrame = 1;
        remainingPins = 10;
      } else if (r2 === undefined) {
        rollInFrame = 2;
        remainingPins = r1 === 10 ? 10 : 10 - r1;
      } else if ((r1 === 10 || r1 + r2 === 10) && r3 === undefined) {
        rollInFrame = 3;
        if (r1 === 10 && r2 !== 10) {
          remainingPins = 10 - r2;
        } else {
          remainingPins = 10;
        }
      } else {
        complete = true;
        remainingPins = 0;
      }
    }
  }

  return {
    frames,
    total: runningTotal,
    complete,
    currentFrame,
    rollInFrame,
    remainingPins,
  };
}

export function toBowlingPlayerScore(card: BowlingCardState): BowlingPlayerScore {
  const calc = calculateBowlingFrames(card.rolls);
  return {
    seat: card.seat,
    name: card.name,
    frames: calc.frames,
    total: calc.total,
  };
}
