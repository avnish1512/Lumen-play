import { AIR_HOCKEY } from '../../../shared/constants.js';
import type { PlayerSide } from '../../../shared/types.js';
import { clamp } from '../../shared/motion.js';

export interface CircleBody {
  x: number;
  z: number;
  vx: number;
  vz: number;
  radius: number;
}

export function applyDeadZoneTilt(angleDeg: number): number {
  const abs = Math.abs(angleDeg);
  if (abs <= AIR_HOCKEY.DEAD_ZONE_DEG) return 0;
  const effective = Math.min(abs, AIR_HOCKEY.FULL_RANGE_DEG) - AIR_HOCKEY.DEAD_ZONE_DEG;
  const span = AIR_HOCKEY.FULL_RANGE_DEG - AIR_HOCKEY.DEAD_ZONE_DEG;
  return Math.sign(angleDeg) * (effective / span);
}

export function tiltToMalletTarget(
  relBeta: number,
  relGamma: number,
  side: PlayerSide
): { x: number; z: number } {
  const nx = applyDeadZoneTilt(relGamma);
  const nz = applyDeadZoneTilt(relBeta);

  const halfW = AIR_HOCKEY.TABLE_WIDTH / 2 - AIR_HOCKEY.MALLET_RADIUS - 2;
  const halfL = AIR_HOCKEY.TABLE_LENGTH / 2 - AIR_HOCKEY.MALLET_RADIUS - 2;
  const minCenterGap = AIR_HOCKEY.MALLET_RADIUS + 2;

  if (side === 'near') {
    const x = nx * halfW;
    // Near half: z from minCenterGap (center) to halfL (goal line)
    // Tilting forward (negative beta or positive depending on pose) pushes toward center
    const normZ = (nz + 1) / 2; // 0..1
    const z = minCenterGap + normZ * (halfL - minCenterGap);
    return { x: clamp(x, -halfW, halfW), z: clamp(z, minCenterGap, halfL) };
  } else {
    const x = -nx * halfW;
    const normZ = (nz + 1) / 2;
    const z = -(minCenterGap + normZ * (halfL - minCenterGap));
    return { x: clamp(x, -halfW, halfW), z: clamp(z, -halfL, -minCenterGap) };
  }
}

export function clampPuckSpeed(puck: CircleBody): void {
  const speed = Math.hypot(puck.vx, puck.vz);
  if (speed > AIR_HOCKEY.MAX_PUCK_SPEED) {
    const scale = AIR_HOCKEY.MAX_PUCK_SPEED / speed;
    puck.vx *= scale;
    puck.vz *= scale;
  }
}

export function resolveMalletPuckCollision(
  puck: CircleBody,
  mallet: CircleBody,
  strikeBoost = 0
): boolean {
  const dx = puck.x - mallet.x;
  const dz = puck.z - mallet.z;
  const dist = Math.hypot(dx, dz);
  const minDist = puck.radius + mallet.radius;

  if (dist >= minDist || dist === 0) return false;

  const nx = dx / dist;
  const nz = dz / dist;

  // Separate overlap
  const overlap = minDist - dist;
  puck.x += nx * (overlap + 0.1);
  puck.z += nz * (overlap + 0.1);

  // Relative velocity along normal
  const rvx = puck.vx - mallet.vx;
  const rvz = puck.vz - mallet.vz;
  const velAlongNormal = rvx * nx + rvz * nz;

  if (velAlongNormal < 0) {
    const e = AIR_HOCKEY.MALLET_RESTITUTION;
    const impulse = -(1 + e) * velAlongNormal;
    puck.vx += impulse * nx;
    puck.vz += impulse * nz;
  }

  // Add mallet velocity + optional strike surge
  puck.vx += mallet.vx * 0.45 + nx * strikeBoost;
  puck.vz += mallet.vz * 0.45 + nz * strikeBoost;

  clampPuckSpeed(puck);
  return true;
}

export interface AirHockeyStepResult {
  goalScoredBy: PlayerSide | null;
  wallHit: boolean;
  malletHit: boolean;
}

export function stepAirHockeyPhysics(
  puck: CircleBody,
  nearMallet: CircleBody,
  farMallet: CircleBody,
  dt: number,
  nearStrikeBoost = 0,
  farStrikeBoost = 0
): AirHockeyStepResult {
  puck.x += puck.vx * dt;
  puck.z += puck.vz * dt;
  puck.vx *= AIR_HOCKEY.FRICTION;
  puck.vz *= AIR_HOCKEY.FRICTION;

  let wallHit = false;
  const halfW = AIR_HOCKEY.TABLE_WIDTH / 2;
  const halfL = AIR_HOCKEY.TABLE_LENGTH / 2;
  const goalHalf = AIR_HOCKEY.GOAL_WIDTH / 2;

  // Side walls
  if (puck.x - puck.radius < -halfW) {
    puck.x = -halfW + puck.radius;
    puck.vx = Math.abs(puck.vx) * AIR_HOCKEY.WALL_RESTITUTION;
    wallHit = true;
  } else if (puck.x + puck.radius > halfW) {
    puck.x = halfW - puck.radius;
    puck.vx = -Math.abs(puck.vx) * AIR_HOCKEY.WALL_RESTITUTION;
    wallHit = true;
  }

  // Goal checks at z = +/- halfL
  const inGoalMouth = Math.abs(puck.x) <= goalHalf - puck.radius * 0.25;

  if (puck.z - puck.radius < -halfL) {
    if (inGoalMouth) {
      if (puck.z < -halfL - puck.radius) {
        return { goalScoredBy: 'near', wallHit, malletHit: false };
      }
    } else {
      puck.z = -halfL + puck.radius;
      puck.vz = Math.abs(puck.vz) * AIR_HOCKEY.WALL_RESTITUTION;
      wallHit = true;
    }
  } else if (puck.z + puck.radius > halfL) {
    if (inGoalMouth) {
      if (puck.z > halfL + puck.radius) {
        return { goalScoredBy: 'far', wallHit, malletHit: false };
      }
    } else {
      puck.z = halfL - puck.radius;
      puck.vz = -Math.abs(puck.vz) * AIR_HOCKEY.WALL_RESTITUTION;
      wallHit = true;
    }
  }

  const hitNear = resolveMalletPuckCollision(puck, nearMallet, nearStrikeBoost);
  const hitFar = resolveMalletPuckCollision(puck, farMallet, farStrikeBoost);

  clampPuckSpeed(puck);

  return {
    goalScoredBy: null,
    wallHit,
    malletHit: hitNear || hitFar,
  };
}
