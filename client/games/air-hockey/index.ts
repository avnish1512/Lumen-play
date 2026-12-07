import * as THREE from 'three';
import { AIR_HOCKEY } from '../../../shared/constants.js';
import type {
  GameCallbacks,
  GameVisualSnapshot,
  LumenGame,
} from '../../../shared/gameInterface.js';
import type {
  Difficulty,
  GameId,
  Mode,
  MotionFrame,
  Player,
  PlayerSide,
  Room,
  Score,
  Swing,
  Touch,
} from '../../../shared/types.js';
import { clamp, wrapAngleDiff } from '../../shared/motion.js';
import { AirHockeyBot } from './bot.js';
import {
  stepAirHockeyPhysics,
  tiltToMalletTarget,
  type CircleBody,
} from './physics.js';

export class AirHockeyGame implements LumenGame {
  public readonly id: GameId = 'air-hockey';
  public readonly minPlayers = 1;
  public readonly maxPlayers = 2;
  public readonly modes: Array<Mode> = ['solo', 'couch', 'online'];

  private room!: Room;
  private callbacks?: GameCallbacks;
  private difficulty: Difficulty = 'medium';
  private bot = new AirHockeyBot('medium');

  private scores: [number, number] = [0, 0];
  private winner: number | null = null;
  private statusText = 'First to 7 wins!';

  private puck: CircleBody = { x: 0, z: 0, vx: 0, vz: 0, radius: AIR_HOCKEY.PUCK_RADIUS };
  private nearMallet: CircleBody = { x: 0, z: 75, vx: 0, vz: 0, radius: AIR_HOCKEY.MALLET_RADIUS };
  private farMallet: CircleBody = { x: 0, z: -75, vx: 0, vz: 0, radius: AIR_HOCKEY.MALLET_RADIUS };

  private nearTarget = { x: 0, z: 75 };
  private farTarget = { x: 0, z: -75 };
  private strikeBoost: Record<PlayerSide, number> = { near: 0, far: 0 };
  private goalPause = 0;
  private lastSwingInfo: Record<PlayerSide, { t: number; yaw: number }> = {
    near: { t: 0, yaw: 0 },
    far: { t: 0, yaw: 0 },
  };
  private lastScorer: PlayerSide | null = null;
  private lastScoreSeq = 0;

  // Three.js meshes
  private rootGroup: THREE.Group | null = null;
  private puckMesh: THREE.Mesh | null = null;
  private nearMalletMesh: THREE.Mesh | null = null;
  private farMalletMesh: THREE.Mesh | null = null;
  private trailLine: THREE.Line | null = null;
  private trailPoints: THREE.Vector3[] = [];

  public init(room: Room, callbacks?: GameCallbacks): void {
    this.room = room;
    this.callbacks = callbacks;
    this.difficulty = room.difficulty ?? 'medium';
    this.bot.setDifficulty(this.difficulty);
    this.reset(this.difficulty);
  }

  public reset(difficulty?: Difficulty): void {
    if (difficulty) {
      this.difficulty = difficulty;
      this.bot.setDifficulty(difficulty);
    }
    this.scores = [0, 0];
    this.winner = null;
    this.bot.reset();
    this.resetPuck('near');
    this.statusText = 'First to 7 wins!';
    this.emitScore();
  }

  private resetPuck(serveTo: PlayerSide): void {
    this.puck = {
      x: 0,
      z: serveTo === 'near' ? 25 : -25,
      vx: 0,
      vz: 0,
      radius: AIR_HOCKEY.PUCK_RADIUS,
    };
    this.nearMallet = { x: 0, z: 75, vx: 0, vz: 0, radius: AIR_HOCKEY.MALLET_RADIUS };
    this.farMallet = { x: 0, z: -75, vx: 0, vz: 0, radius: AIR_HOCKEY.MALLET_RADIUS };
    this.nearTarget = { x: 0, z: 75 };
    this.farTarget = { x: 0, z: -75 };
    this.trailPoints = [];
  }

  private resolveSide(player: Player): PlayerSide {
    if (player.side) return player.side;
    return player.seat % 2 === 0 ? 'near' : 'far';
  }

  private getSideName(side: PlayerSide): string {
    const p = this.room?.players.find((pl) => pl.side === side);
    if (p) return p.name;
    if (this.room?.mode === 'solo' && side === 'far') return 'Bot';
    return side === 'near' ? 'Player 1' : 'Player 2';
  }

  public onMotion(player: Player, frame: MotionFrame): void {
    const side = this.resolveSide(player);
    const neutral = player.neutral ?? { beta: 0, gamma: 0 };
    const relBeta = wrapAngleDiff(frame.beta, neutral.beta);
    const relGamma = wrapAngleDiff(frame.gamma, neutral.gamma);
    const target = tiltToMalletTarget(relBeta, relGamma, side);

    if (side === 'near') {
      this.nearTarget = target;
    } else {
      this.farTarget = target;
    }
  }

  public onSwing(player: Player, swing: Swing): void {
    const side = this.resolveSide(player);
    // Quick forward push triggers a strike surge
    const boost = clamp(swing.speed * 14, 180, 340);
    this.triggerStrike(side, boost);
  }

  public onTouch(player: Player, touch: Touch): void {
    const side = this.resolveSide(player);
    if (touch.action === 'move' && typeof touch.x === 'number' && typeof touch.y === 'number') {
      const halfW = AIR_HOCKEY.TABLE_WIDTH / 2 - AIR_HOCKEY.MALLET_RADIUS - 2;
      const halfL = AIR_HOCKEY.TABLE_LENGTH / 2 - AIR_HOCKEY.MALLET_RADIUS - 2;
      const minCenter = AIR_HOCKEY.MALLET_RADIUS + 2;
      if (side === 'near') {
        this.nearTarget.x = clamp(touch.x, -1, 1) * halfW;
        this.nearTarget.z = clamp(minCenter + ((touch.y + 1) / 2) * (halfL - minCenter), minCenter, halfL);
      } else {
        this.farTarget.x = clamp(-touch.x, -1, 1) * halfW;
        this.farTarget.z = -clamp(minCenter + ((touch.y + 1) / 2) * (halfL - minCenter), minCenter, halfL);
      }
      return;
    }

    if (touch.action === 'strike' || touch.action === 'forehand') {
      this.triggerStrike(side, 280);
    }
  }

  private triggerStrike(side: PlayerSide, boost: number): void {
    this.strikeBoost[side] = boost;
    this.lastSwingInfo[side] = { t: Date.now(), yaw: 12 };
    const mallet = side === 'near' ? this.nearMallet : this.farMallet;
    const target = side === 'near' ? this.nearTarget : this.farTarget;
    const dirZ = side === 'near' ? -1 : 1;
    const minCenter = AIR_HOCKEY.MALLET_RADIUS + 2;
    const halfL = AIR_HOCKEY.TABLE_LENGTH / 2 - AIR_HOCKEY.MALLET_RADIUS - 2;

    // Lunge slightly forward toward center
    if (side === 'near') {
      target.z = clamp(mallet.z + dirZ * 24, minCenter, halfL);
    } else {
      target.z = clamp(mallet.z + dirZ * 24, -halfL, -minCenter);
    }
  }

  public onLocalPointer(nx: number, ny: number): void {
    const halfW = AIR_HOCKEY.TABLE_WIDTH / 2 - AIR_HOCKEY.MALLET_RADIUS - 2;
    const halfL = AIR_HOCKEY.TABLE_LENGTH / 2 - AIR_HOCKEY.MALLET_RADIUS - 2;
    const minCenter = AIR_HOCKEY.MALLET_RADIUS + 2;
    this.nearTarget.x = clamp(nx, -1, 1) * halfW;
    this.nearTarget.z = clamp(minCenter + ((ny + 1) / 2) * (halfL - minCenter), minCenter, halfL);
  }

  public onLocalAction(action: Touch['action']): void {
    if (action === 'strike' || action === 'forehand') {
      this.triggerStrike('near', 280);
    }
  }

  private moveMalletToward(mallet: CircleBody, target: { x: number; z: number }, dt: number): void {
    const lerp = Math.min(1, dt * 18);
    const nextX = mallet.x + (target.x - mallet.x) * lerp;
    const nextZ = mallet.z + (target.z - mallet.z) * lerp;
    mallet.vx = (nextX - mallet.x) / dt;
    mallet.vz = (nextZ - mallet.z) / dt;
    mallet.x = nextX;
    mallet.z = nextZ;
  }

  public update(dt: number): void {
    if (this.isOver()) return;

    if (this.goalPause > 0) {
      this.goalPause -= dt;
      if (this.goalPause <= 0) {
        this.statusText = 'Play!';
        this.emitScore();
      }
      return;
    }

    this.moveMalletToward(this.nearMallet, this.nearTarget, dt);

    if (this.room?.mode === 'solo') {
      this.bot.update(dt, this.puck, this.farMallet);
    } else {
      this.moveMalletToward(this.farMallet, this.farTarget, dt);
    }

    const res = stepAirHockeyPhysics(
      this.puck,
      this.nearMallet,
      this.farMallet,
      dt,
      this.strikeBoost.near,
      this.strikeBoost.far
    );

    // Decay strike boost quickly after collision window
    this.strikeBoost.near = Math.max(0, this.strikeBoost.near - dt * 1400);
    this.strikeBoost.far = Math.max(0, this.strikeBoost.far - dt * 1400);

    if (res.malletHit) {
      this.callbacks?.onAudio?.({ type: 'hit', intensity: 0.85 });
      this.callbacks?.onVibrate?.(25);
    } else if (res.wallHit) {
      this.callbacks?.onAudio?.({ type: 'bounce', intensity: 0.45 });
    }

    this.trailPoints.push(new THREE.Vector3(this.puck.x, 4, this.puck.z));
    if (this.trailPoints.length > 18) this.trailPoints.shift();

    if (res.goalScoredBy) {
      this.lastScorer = res.goalScoredBy;
      this.lastScoreSeq += 1;
      const idx = res.goalScoredBy === 'near' ? 0 : 1;
      this.scores[idx] += 1;
      const scorerName = this.getSideName(res.goalScoredBy);
      this.statusText = `${scorerName} scores!`;

      if (this.scores[idx] >= AIR_HOCKEY.WIN_SCORE) {
        this.winner = idx;
        this.callbacks?.onAudio?.({ type: 'win' });
      } else {
        this.callbacks?.onAudio?.({ type: 'score', side: res.goalScoredBy });
        this.resetPuck(res.goalScoredBy === 'near' ? 'far' : 'near');
        this.goalPause = 0.9;
      }
      this.callbacks?.onVibrate?.([40, 50, 40]);
      this.emitScore();
    }
  }

  private emitScore(): void {
    this.callbacks?.onScore?.(this.getScore());
  }

  public getScore(): Score {
    const winnerName =
      this.winner !== null
        ? this.getSideName(this.winner === 0 ? 'near' : 'far')
        : undefined;
    return {
      points: [this.scores[0], this.scores[1]],
      winner: this.winner,
      winnerName,
      statusText: this.statusText,
    };
  }

  public isOver(): boolean {
    return this.winner !== null;
  }

  public getVisualSnapshot(): GameVisualSnapshot {
    return {
      players: [
        {
          seat: 0,
          side: 'near',
          x: this.nearMallet.x,
          z: AIR_HOCKEY.TABLE_LENGTH / 2 + 32,
          faceTiltDeg: 0,
          lastSwingTime: this.lastSwingInfo.near.t,
          lastSwingYaw: this.lastSwingInfo.near.yaw,
          isWaiting: this.goalPause > 0,
        },
        {
          seat: 1,
          side: 'far',
          x: this.farMallet.x,
          z: -AIR_HOCKEY.TABLE_LENGTH / 2 - 32,
          faceTiltDeg: 0,
          lastSwingTime: this.lastSwingInfo.far.t,
          lastSwingYaw: this.lastSwingInfo.far.yaw,
          isWaiting: this.goalPause > 0,
        },
      ],
      lastScorer: this.lastScorer,
      lastScoreSeq: this.lastScoreSeq,
      rallyState: this.statusText,
    };
  }

  public render(scene: THREE.Scene): void {
    if (!this.rootGroup) {
      this.buildScene(scene);
    }
    if (this.puckMesh) {
      this.puckMesh.position.set(this.puck.x, 2.4, this.puck.z);
    }
    if (this.nearMalletMesh) {
      this.nearMalletMesh.position.set(this.nearMallet.x, 3.5, this.nearMallet.z);
    }
    if (this.farMalletMesh) {
      this.farMalletMesh.position.set(this.farMallet.x, 3.5, this.farMallet.z);
    }
    if (this.trailLine && this.trailPoints.length >= 2) {
      this.trailLine.geometry.setFromPoints(this.trailPoints);
      this.trailLine.visible = true;
    } else if (this.trailLine) {
      this.trailLine.visible = false;
    }
  }

  public dispose(scene: THREE.Scene): void {
    if (this.rootGroup) {
      scene.remove(this.rootGroup);
      this.rootGroup = null;
    }
  }

  private buildScene(scene: THREE.Scene): void {
    const group = new THREE.Group();
    const w = AIR_HOCKEY.TABLE_WIDTH;
    const l = AIR_HOCKEY.TABLE_LENGTH;

    // Rink surface
    const surfaceGeo = new THREE.BoxGeometry(w, 4, l);
    const surfaceMat = new THREE.MeshStandardMaterial({
      color: 0x070d20,
      roughness: 0.2,
      metalness: 0.35,
    });
    const surface = new THREE.Mesh(surfaceGeo, surfaceMat);
    surface.position.set(0, -2, 0);
    surface.receiveShadow = true;
    group.add(surface);

    // Center line & circle
    const centerLine = new THREE.Mesh(
      new THREE.PlaneGeometry(w, 1.5),
      new THREE.MeshBasicMaterial({ color: 0xff2bd6, transparent: true, opacity: 0.5, side: THREE.DoubleSide })
    );
    centerLine.rotation.x = -Math.PI / 2;
    centerLine.position.y = 0.2;
    group.add(centerLine);

    const centerCircle = new THREE.Mesh(
      new THREE.RingGeometry(19, 20.5, 40),
      new THREE.MeshBasicMaterial({ color: 0x00f0ff, transparent: true, opacity: 0.55, side: THREE.DoubleSide })
    );
    centerCircle.rotation.x = -Math.PI / 2;
    centerCircle.position.y = 0.25;
    group.add(centerCircle);

    // Neon side rails and goal rails
    const railMat = new THREE.MeshBasicMaterial({ color: 0x00f0ff });
    const leftRail = new THREE.Mesh(new THREE.BoxGeometry(2.5, 6, l), railMat);
    leftRail.position.set(-w / 2 - 1.25, 3, 0);
    const rightRail = new THREE.Mesh(new THREE.BoxGeometry(2.5, 6, l), railMat);
    rightRail.position.set(w / 2 + 1.25, 3, 0);
    group.add(leftRail, rightRail);

    const sideGoalSeg = (w - AIR_HOCKEY.GOAL_WIDTH) / 2;
    for (const zSign of [-1, 1]) {
      const zPos = zSign * (l / 2 + 1.25);
      const segL = new THREE.Mesh(new THREE.BoxGeometry(sideGoalSeg, 6, 2.5), railMat);
      segL.position.set(-w / 2 + sideGoalSeg / 2, 3, zPos);
      const segR = new THREE.Mesh(new THREE.BoxGeometry(sideGoalSeg, 6, 2.5), railMat);
      segR.position.set(w / 2 - sideGoalSeg / 2, 3, zPos);

      const goalGlow = new THREE.Mesh(
        new THREE.BoxGeometry(AIR_HOCKEY.GOAL_WIDTH, 1.2, 3),
        new THREE.MeshBasicMaterial({ color: zSign > 0 ? 0x00f0ff : 0xff2bd6 })
      );
      goalGlow.position.set(0, 0.7, zSign * (l / 2));
      group.add(segL, segR, goalGlow);
    }

    // Puck
    this.puckMesh = new THREE.Mesh(
      new THREE.CylinderGeometry(AIR_HOCKEY.PUCK_RADIUS, AIR_HOCKEY.PUCK_RADIUS, 2.6, 24),
      new THREE.MeshStandardMaterial({
        color: 0xffffff,
        emissive: 0x00f0ff,
        emissiveIntensity: 1.4,
      })
    );
    this.puckMesh.castShadow = true;
    group.add(this.puckMesh);

    // Mallets
    this.nearMalletMesh = this.createMalletMesh(0x00f0ff);
    this.farMalletMesh = this.createMalletMesh(0xff2bd6);
    group.add(this.nearMalletMesh, this.farMalletMesh);

    // Trail
    this.trailLine = new THREE.Line(
      new THREE.BufferGeometry(),
      new THREE.LineBasicMaterial({ color: 0xff2bd6, transparent: true, opacity: 0.75 })
    );
    group.add(this.trailLine);

    this.rootGroup = group;
    scene.add(group);
  }

  private createMalletMesh(color: number): THREE.Mesh {
    const geo = new THREE.CylinderGeometry(AIR_HOCKEY.MALLET_RADIUS, AIR_HOCKEY.MALLET_RADIUS + 1, 5, 28);
    const mat = new THREE.MeshStandardMaterial({
      color: 0x101834,
      emissive: color,
      emissiveIntensity: 0.9,
      roughness: 0.25,
    });
    return new THREE.Mesh(geo, mat);
  }
}
