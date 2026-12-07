import * as CANNON from 'cannon-es';
import { BOWLING } from '../../../shared/constants.js';

export interface PinPose {
  x: number;
  y: number;
  z: number;
  qx: number;
  qy: number;
  qz: number;
  qw: number;
  standing: boolean;
}

export interface BallPose {
  x: number;
  y: number;
  z: number;
  qx: number;
  qy: number;
  qz: number;
  qw: number;
}

// Lane coordinates in cm, scaled into meters inside cannon-es (1 m = 100 cm)
// because cannon-es gravity & inertia behave best in SI meters.
const CM_TO_M = 0.01;
const M_TO_CM = 100;

export class BowlingPhysicsWorld {
  private world: CANNON.World;
  private ballBody: CANNON.Body;
  private pinBodies: CANNON.Body[] = [];
  private pinStandingMask: boolean[] = Array(10).fill(true);
  private pinMaterial: CANNON.Material;
  private ballMaterial: CANNON.Material;
  private laneMaterial: CANNON.Material;

  private readonly pinDeckZ = -BOWLING.LANE_LENGTH + 180; // -1649 cm
  private readonly startZ = 95; // cm (near foul line)

  constructor() {
    this.world = new CANNON.World({
      gravity: new CANNON.Vec3(0, -9.81, 0),
      allowSleep: true,
    });
    this.world.broadphase = new CANNON.SAPBroadphase(this.world);
    this.world.defaultContactMaterial.restitution = 0.35;
    this.world.defaultContactMaterial.friction = 0.14;

    this.laneMaterial = new CANNON.Material('lane');
    this.ballMaterial = new CANNON.Material('ball');
    this.pinMaterial = new CANNON.Material('pin');

    this.world.addContactMaterial(
      new CANNON.ContactMaterial(this.laneMaterial, this.ballMaterial, {
        friction: 0.08,
        restitution: 0.15,
      })
    );
    this.world.addContactMaterial(
      new CANNON.ContactMaterial(this.laneMaterial, this.pinMaterial, {
        friction: 0.32,
        restitution: 0.25,
      })
    );
    this.world.addContactMaterial(
      new CANNON.ContactMaterial(this.ballMaterial, this.pinMaterial, {
        friction: 0.18,
        restitution: 0.55,
      })
    );
    this.world.addContactMaterial(
      new CANNON.ContactMaterial(this.pinMaterial, this.pinMaterial, {
        friction: 0.22,
        restitution: 0.55,
      })
    );

    // Static lane floor
    const floorBody = new CANNON.Body({
      mass: 0,
      material: this.laneMaterial,
      shape: new CANNON.Box(
        new CANNON.Vec3(
          (BOWLING.LANE_WIDTH * 0.5) * CM_TO_M,
          0.1,
          (BOWLING.LANE_LENGTH * 0.65) * CM_TO_M
        )
      ),
      position: new CANNON.Vec3(0, -0.1, (-BOWLING.LANE_LENGTH * 0.45) * CM_TO_M),
    });
    this.world.addBody(floorBody);

    // Backstop wall behind pins
    const backWall = new CANNON.Body({
      mass: 0,
      shape: new CANNON.Box(new CANNON.Vec3(1.2, 0.8, 0.15)),
      position: new CANNON.Vec3(0, 0.5, (-BOWLING.LANE_LENGTH - 55) * CM_TO_M),
    });
    this.world.addBody(backWall);

    // Bowling ball body (~7 kg)
    this.ballBody = new CANNON.Body({
      mass: 7.0,
      material: this.ballMaterial,
      shape: new CANNON.Sphere(BOWLING.BALL_RADIUS * CM_TO_M),
      linearDamping: 0.04,
      angularDamping: 0.08,
    });
    this.world.addBody(this.ballBody);

    // 10 pins in triangle
    const pinShape = new CANNON.Cylinder(
      BOWLING.PIN_RADIUS * 0.65 * CM_TO_M,
      BOWLING.PIN_RADIUS * CM_TO_M,
      BOWLING.PIN_HEIGHT * CM_TO_M,
      10
    );

    for (let i = 0; i < 10; i++) {
      const body = new CANNON.Body({
        mass: 1.55,
        material: this.pinMaterial,
        shape: pinShape,
        allowSleep: true,
        sleepSpeedLimit: BOWLING.SLEEP_SPEED_THRESHOLD * CM_TO_M,
        sleepTimeLimit: 0.45,
        linearDamping: 0.12,
        angularDamping: 0.18,
      });
      this.pinBodies.push(body);
      this.world.addBody(body);
    }

    this.resetPins(Array(10).fill(true));
    this.parkBall(0);
  }

  public getTrianglePositionsCm(): Array<{ x: number; z: number }> {
    const spacingX = 30.48; // 12 inches in cm
    const spacingZ = 26.4;
    const positions: Array<{ x: number; z: number }> = [];
    for (let row = 0; row < 4; row++) {
      const z = this.pinDeckZ - row * spacingZ;
      for (let col = 0; col <= row; col++) {
        const x = (col - row / 2) * spacingX;
        positions.push({ x, z });
      }
    }
    return positions;
  }

  public resetPins(standingMask: boolean[]): void {
    const positions = this.getTrianglePositionsCm();
    const halfH = (BOWLING.PIN_HEIGHT * 0.5) * CM_TO_M;

    for (let i = 0; i < 10; i++) {
      const body = this.pinBodies[i];
      const standing = standingMask[i] ?? true;
      this.pinStandingMask[i] = standing;

      body.velocity.set(0, 0, 0);
      body.angularVelocity.set(0, 0, 0);
      body.quaternion.set(0, 0, 0, 1);

      if (standing) {
        body.type = CANNON.Body.DYNAMIC;
        body.mass = 1.55;
        body.updateMassProperties();
        body.position.set(positions[i].x * CM_TO_M, halfH + 0.002, positions[i].z * CM_TO_M);
        body.sleep();
      } else {
        // Move knocked pins out of play below lane
        body.type = CANNON.Body.STATIC;
        body.mass = 0;
        body.updateMassProperties();
        body.position.set(0, -5, 10);
      }
    }
  }

  public parkBall(xCm: number): void {
    const clampedX = Math.max(-38, Math.min(38, xCm));
    this.ballBody.velocity.set(0, 0, 0);
    this.ballBody.angularVelocity.set(0, 0, 0);
    this.ballBody.quaternion.set(0, 0, 0, 1);
    this.ballBody.position.set(
      clampedX * CM_TO_M,
      BOWLING.BALL_RADIUS * CM_TO_M,
      this.startZ * CM_TO_M
    );
    this.ballBody.sleep();
  }

  public launchBall(xCm: number, speedCm: number, aimAngleDeg: number, spinAmount: number): void {
    this.parkBall(xCm);
    this.ballBody.wakeUp();

    const clampedSpeed = Math.max(
      BOWLING.MIN_THROW_SPEED,
      Math.min(BOWLING.MAX_THROW_SPEED, speedCm)
    );
    const rad = (Math.max(-16, Math.min(16, aimAngleDeg)) * Math.PI) / 180;
    const vx = Math.sin(rad) * clampedSpeed * CM_TO_M;
    const vz = -Math.cos(rad) * clampedSpeed * CM_TO_M;

    this.ballBody.velocity.set(vx, 0, vz);
    // Initial spin creates realistic hook curve via Magnus/friction coupling
    this.ballBody.angularVelocity.set(
      vz / (BOWLING.BALL_RADIUS * CM_TO_M),
      spinAmount * 0.45,
      spinAmount * 1.15
    );
  }

  public step(dt: number, curveTorque = 0): void {
    // Apply subtle lateral hook from wrist curve while ball is on the lane
    const bz = this.ballBody.position.z * M_TO_CM;
    if (bz > this.pinDeckZ - 40 && this.ballBody.velocity.length() > 0.5) {
      this.ballBody.applyForce(new CANNON.Vec3(curveTorque * 0.14, 0, 0));
    }

    this.world.step(dt);

    // Put resting pins to sleep to keep frame rate steady
    for (let i = 0; i < this.pinBodies.length; i++) {
      const p = this.pinBodies[i];
      if (!this.pinStandingMask[i]) continue;
      if (
        p.sleepState === CANNON.Body.AWAKE &&
        p.velocity.length() < BOWLING.SLEEP_SPEED_THRESHOLD * CM_TO_M &&
        p.angularVelocity.length() < BOWLING.SLEEP_ANGULAR_THRESHOLD
      ) {
        p.sleep();
      }
    }
  }

  public getBallPose(): BallPose {
    return {
      x: this.ballBody.position.x * M_TO_CM,
      y: this.ballBody.position.y * M_TO_CM,
      z: this.ballBody.position.z * M_TO_CM,
      qx: this.ballBody.quaternion.x,
      qy: this.ballBody.quaternion.y,
      qz: this.ballBody.quaternion.z,
      qw: this.ballBody.quaternion.w,
    };
  }

  public getPinPoses(): PinPose[] {
    return this.pinBodies.map((p, i) => ({
      x: p.position.x * M_TO_CM,
      y: p.position.y * M_TO_CM,
      z: p.position.z * M_TO_CM,
      qx: p.quaternion.x,
      qy: p.quaternion.y,
      qz: p.quaternion.z,
      qw: p.quaternion.w,
      standing: this.isPinStanding(i),
    }));
  }

  public isPinStanding(index: number): boolean {
    if (!this.pinStandingMask[index]) return false;
    const p = this.pinBodies[index];
    if (p.position.y < -0.5) return false;
    // Check pin local up vector dot world up (cos(tilt) > 0.72 => < ~44 deg tilt)
    const up = new CANNON.Vec3(0, 1, 0);
    const rotated = p.quaternion.vmult(up);
    return rotated.y > 0.72;
  }

  public countKnockedSinceMask(): { knocked: number; nextMask: boolean[] } {
    let knocked = 0;
    const nextMask: boolean[] = [];
    for (let i = 0; i < 10; i++) {
      if (!this.pinStandingMask[i]) {
        nextMask.push(false);
      } else {
        const standing = this.isPinStanding(i);
        nextMask.push(standing);
        if (!standing) knocked += 1;
      }
    }
    return { knocked, nextMask };
  }

  public arePinsSettled(): boolean {
    for (let i = 0; i < 10; i++) {
      if (!this.pinStandingMask[i]) continue;
      const p = this.pinBodies[i];
      if (
        p.sleepState === CANNON.Body.AWAKE &&
        (p.velocity.length() > 0.12 || p.angularVelocity.length() > 0.6)
      ) {
        return false;
      }
    }
    return true;
  }
}
