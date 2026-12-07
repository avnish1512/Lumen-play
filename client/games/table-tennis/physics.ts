import { TABLE_TENNIS } from '../../../shared/constants.js';
import type { PlayerSide, Swing, Touch } from '../../../shared/types.js';

export interface Vec3 {
  x: number;
  y: number;
  z: number;
}

export interface TimedPaddleSample {
  t: number;
  x: number;
  y: number;
  z: number;
}

export interface BallState {
  pos: Vec3;
  vel: Vec3;
  active: boolean;
  lastHitBy: PlayerSide | null;
  bouncesNear: number;
  bouncesFar: number;
  isServe: boolean;
  serveBouncedServerSide: boolean;
}

export function createIdleBall(server: PlayerSide): BallState {
  const z = server === 'near' ? TABLE_TENNIS.TABLE_LENGTH / 2 - 12 : -TABLE_TENNIS.TABLE_LENGTH / 2 + 12;
  return {
    pos: { x: 0, y: TABLE_TENNIS.TABLE_HEIGHT + 24, z },
    vel: { x: 0, y: 0, z: 0 },
    active: false,
    lastHitBy: server,
    bouncesNear: 0,
    bouncesFar: 0,
    isServe: true,
    serveBouncedServerSide: false,
  };
}

export function isPointOnTable(x: number, z: number): boolean {
  const halfW = TABLE_TENNIS.TABLE_WIDTH / 2 + TABLE_TENNIS.BALL_RADIUS;
  const halfL = TABLE_TENNIS.TABLE_LENGTH / 2 + TABLE_TENNIS.BALL_RADIUS;
  return Math.abs(x) <= halfW && Math.abs(z) <= halfL;
}

export function interpolatePaddleAt(samples: TimedPaddleSample[], targetTime: number): Vec3 | null {
  if (samples.length === 0) return null;
  if (samples.length === 1 || targetTime <= samples[0].t) {
    const s = samples[0];
    return { x: s.x, y: s.y, z: s.z };
  }
  const last = samples[samples.length - 1];
  if (targetTime >= last.t) {
    return { x: last.x, y: last.y, z: last.z };
  }

  for (let i = 0; i < samples.length - 1; i++) {
    const a = samples[i];
    const b = samples[i + 1];
    if (targetTime >= a.t && targetTime <= b.t) {
      const span = Math.max(1, b.t - a.t);
      const alpha = (targetTime - a.t) / span;
      return {
        x: a.x + (b.x - a.x) * alpha,
        y: a.y + (b.y - a.y) * alpha,
        z: a.z + (b.z - a.z) * alpha,
      };
    }
  }
  return { x: last.x, y: last.y, z: last.z };
}

export function checkPaddleHit(
  ballPos: Vec3,
  paddlePos: Vec3,
  radius: number = TABLE_TENNIS.PADDLE_RADIUS
): boolean {
  const dx = ballPos.x - paddlePos.x;
  const dy = ballPos.y - paddlePos.y;
  const dz = ballPos.z - paddlePos.z;
  const dist = Math.hypot(dx, dy, dz);
  return dist <= radius;
}

export function computeShotVelocity(
  swing: Swing,
  side: PlayerSide,
  paddleX: number
): Vec3 {
  const dirZ = side === 'near' ? -1 : 1;
  const clampedSpeed = Math.min(TABLE_TENNIS.MAX_SWING_SPEED, Math.max(10, swing.speed));
  const powerRatio = (clampedSpeed - 10) / (TABLE_TENNIS.MAX_SWING_SPEED - 10);
  const baseSpeed =
    TABLE_TENNIS.MIN_BALL_SPEED +
    powerRatio * (TABLE_TENNIS.MAX_BALL_SPEED - TABLE_TENNIS.MIN_BALL_SPEED);

  // Swing yaw aims left/right; also gently guides back toward table center if edge shot
  const yawRad = (Math.max(-32, Math.min(32, swing.yaw)) * Math.PI) / 180;
  const centerBias = -paddleX * 0.65;
  const vx = Math.sin(yawRad) * baseSpeed * 0.72 + centerBias;

  // Face tilt: positive (open face) adds loft; negative (closed) drives low & fast
  const loftDeg = Math.max(-18, Math.min(35, swing.face));
  const vy = 155 + (loftDeg + 15) * 4.8 + (1 - powerRatio) * 35;
  const vz = dirZ * baseSpeed * Math.cos(yawRad);

  return { x: vx, y: vy, z: vz };
}

export function computeTouchShotVelocity(
  touch: Touch,
  side: PlayerSide,
  paddleX: number
): Vec3 {
  const dirZ = side === 'near' ? -1 : 1;
  let speed = 440;
  let vy = 225;
  let yaw = 0;

  if (touch.action === 'lob') {
    speed = 320;
    vy = 360;
  } else if (touch.action === 'backhand') {
    speed = 460;
    vy = 215;
    yaw = side === 'near' ? -12 : 12;
  } else if (touch.action === 'forehand') {
    speed = 490;
    vy = 205;
    yaw = side === 'near' ? 10 : -10;
  }

  const yawRad = (yaw * Math.PI) / 180;
  return {
    x: Math.sin(yawRad) * speed * 0.65 - paddleX * 0.55,
    y: vy,
    z: dirZ * speed * Math.cos(yawRad),
  };
}

export function createServeVelocity(side: PlayerSide, aimX = 0): Vec3 {
  const dirZ = side === 'near' ? -1 : 1;
  return {
    x: aimX * 0.6,
    y: -150, // drops to bounce on server side first, then arcs over net
    z: dirZ * 355,
  };
}

export interface StepBallOutcome {
  bouncedOnSide: PlayerSide | null;
  pointWinner: PlayerSide | null;
  reason?: string;
}

export function stepBallPhysics(ball: BallState, dt: number): StepBallOutcome {
  if (!ball.active) {
    return { bouncedOnSide: null, pointWinner: null };
  }

  const prevZ = ball.pos.z;
  const prevY = ball.pos.y;

  // Gravity & subtle air drag
  ball.vel.y -= TABLE_TENNIS.GRAVITY * dt;
  const drag = 1 - TABLE_TENNIS.AIR_DRAG;
  ball.vel.x *= drag;
  ball.vel.z *= drag;

  ball.pos.x += ball.vel.x * dt;
  ball.pos.y += ball.vel.y * dt;
  ball.pos.z += ball.vel.z * dt;

  // Net collision check when crossing z = 0
  if ((prevZ > 0 && ball.pos.z <= 0) || (prevZ < 0 && ball.pos.z >= 0)) {
    const tCross = Math.abs(prevZ) / Math.max(0.0001, Math.abs(ball.pos.z - prevZ));
    const yAtNet = prevY + (ball.pos.y - prevY) * tCross;
    const xAtNet = ball.pos.x;
    const netTop = TABLE_TENNIS.TABLE_HEIGHT + TABLE_TENNIS.NET_HEIGHT;
    const netHalfWidth = TABLE_TENNIS.TABLE_WIDTH / 2 + 8;

    if (
      Math.abs(xAtNet) <= netHalfWidth &&
      yAtNet - TABLE_TENNIS.BALL_RADIUS < netTop &&
      yAtNet + TABLE_TENNIS.BALL_RADIUS >= TABLE_TENNIS.TABLE_HEIGHT
    ) {
      ball.vel.z *= -0.35;
      ball.vel.y *= 0.4;
      ball.pos.z = prevZ > 0 ? TABLE_TENNIS.BALL_RADIUS : -TABLE_TENNIS.BALL_RADIUS;
      ball.active = false;
      const pointWinner: PlayerSide = ball.lastHitBy === 'near' ? 'far' : 'near';
      return { bouncedOnSide: null, pointWinner, reason: 'Net fault' };
    }
  }

  let bouncedOnSide: PlayerSide | null = null;

  // Table surface bounce check
  const surfaceY = TABLE_TENNIS.TABLE_HEIGHT + TABLE_TENNIS.BALL_RADIUS;
  if (
    prevY >= surfaceY &&
    ball.pos.y <= surfaceY &&
    ball.vel.y < 0 &&
    isPointOnTable(ball.pos.x, ball.pos.z)
  ) {
    ball.pos.y = surfaceY;
    // On a serve, bounce cleanly upward with enough height to clear the net
    if (ball.isServe && !ball.serveBouncedServerSide) {
      ball.vel.y = Math.max(255, Math.abs(ball.vel.y) * TABLE_TENNIS.TABLE_BOUNCE_FACTOR);
    } else {
      ball.vel.y = Math.abs(ball.vel.y) * TABLE_TENNIS.TABLE_BOUNCE_FACTOR;
    }

    bouncedOnSide = ball.pos.z >= 0 ? 'near' : 'far';

    if (ball.isServe) {
      if (!ball.serveBouncedServerSide) {
        if (bouncedOnSide !== ball.lastHitBy) {
          ball.active = false;
          return {
            bouncedOnSide,
            pointWinner: ball.lastHitBy === 'near' ? 'far' : 'near',
            reason: 'Serve missed own half',
          };
        }
        ball.serveBouncedServerSide = true;
      } else {
        if (bouncedOnSide === ball.lastHitBy) {
          ball.active = false;
          return {
            bouncedOnSide,
            pointWinner: ball.lastHitBy === 'near' ? 'far' : 'near',
            reason: 'Serve bounced twice on own side',
          };
        }
        ball.isServe = false;
        if (bouncedOnSide === 'near') ball.bouncesNear = 1;
        else ball.bouncesFar = 1;
      }
    } else {
      if (bouncedOnSide === 'near') {
        if (ball.lastHitBy === 'near') {
          ball.active = false;
          return { bouncedOnSide, pointWinner: 'far', reason: 'Bounced on own side' };
        }
        ball.bouncesNear += 1;
        if (ball.bouncesNear >= 2) {
          ball.active = false;
          return { bouncedOnSide, pointWinner: 'far', reason: 'Double bounce' };
        }
      } else {
        if (ball.lastHitBy === 'far') {
          ball.active = false;
          return { bouncedOnSide, pointWinner: 'near', reason: 'Bounced on own side' };
        }
        ball.bouncesFar += 1;
        if (ball.bouncesFar >= 2) {
          ball.active = false;
          return { bouncedOnSide, pointWinner: 'near', reason: 'Double bounce' };
        }
      }
    }
  }

  // Floor / out-of-bounds check
  const outZ = TABLE_TENNIS.TABLE_LENGTH / 2 + 110;
  const outX = TABLE_TENNIS.TABLE_WIDTH / 2 + 95;
  if (ball.pos.y <= TABLE_TENNIS.BALL_RADIUS || Math.abs(ball.pos.z) > outZ || Math.abs(ball.pos.x) > outX) {
    ball.active = false;
    // If ball bounced once on opponent's side before leaving, the striker wins the point!
    if (ball.lastHitBy === 'near') {
      const landed = ball.bouncesFar >= 1;
      return {
        bouncedOnSide,
        pointWinner: landed ? 'near' : 'far',
        reason: landed ? 'Winner!' : 'Out of bounds',
      };
    } else {
      const landed = ball.bouncesNear >= 1;
      return {
        bouncedOnSide,
        pointWinner: landed ? 'far' : 'near',
        reason: landed ? 'Winner!' : 'Out of bounds',
      };
    }
  }

  return { bouncedOnSide, pointWinner: null };
}
