import * as THREE from 'three';
import { INTERPOLATION_DELAY_MS, MOTION, TABLE_TENNIS } from '../../../shared/constants.js';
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
import { TableTennisBot } from './bot.js';
import {
  checkPaddleHit,
  computeShotVelocity,
  computeTouchShotVelocity,
  createIdleBall,
  createServeVelocity,
  interpolatePaddleAt,
  stepBallPhysics,
  type BallState,
  type TimedPaddleSample,
  type Vec3,
} from './physics.js';
import {
  awardTableTennisPoint,
  createTableTennisScore,
  toTableTennisScore,
  type TableTennisScoreState,
} from './scoring.js';

export class TableTennisGame implements LumenGame {
  public readonly id: GameId = 'table-tennis';
  public readonly minPlayers = 1;
  public readonly maxPlayers = 2;
  public readonly modes: Array<Mode> = ['solo', 'couch', 'online'];

  private room!: Room;
  private callbacks?: GameCallbacks;
  private difficulty: Difficulty = 'medium';
  private bot = new TableTennisBot('medium');
  private scoreState: TableTennisScoreState = createTableTennisScore('near');
  private ball: BallState = createIdleBall('near');

  private paddleNear: Vec3 = { x: 0, y: TABLE_TENNIS.TABLE_HEIGHT + 22, z: TABLE_TENNIS.TABLE_LENGTH / 2 + 6 };
  private paddleFar: Vec3 = { x: 0, y: TABLE_TENNIS.TABLE_HEIGHT + 22, z: -TABLE_TENNIS.TABLE_LENGTH / 2 - 6 };

  private paddleHistory: Record<PlayerSide, TimedPaddleSample[]> = {
    near: [],
    far: [],
  };
  private paddleTilt: Record<PlayerSide, { face: number; yaw: number }> = {
    near: { face: 0, yaw: 0 },
    far: { face: 0, yaw: 0 },
  };

  private serveHoldElapsedMs = 0;
  private roundPauseTimer = 0;
  private botServeDelay = 0.85;
  private statusText = 'Hold still & flick to serve';
  private lastSwingInfo: Record<PlayerSide, { t: number; yaw: number }> = {
    near: { t: 0, yaw: 0 },
    far: { t: 0, yaw: 0 },
  };
  private lastScorer: PlayerSide | null = null;
  private lastScoreSeq = 0;

  // Three.js scene objects (lazily created on first render)
  private rootGroup: THREE.Group | null = null;
  private ballMesh: THREE.Mesh | null = null;
  private nearPaddleMesh: THREE.Group | null = null;
  private farPaddleMesh: THREE.Group | null = null;
  private trailLine: THREE.Line | null = null;
  private trailPoints: THREE.Vector3[] = [];
  private sparkGroup: THREE.Group | null = null;
  private sparkLife = 0;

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
    this.scoreState = createTableTennisScore('near');
    this.bot.reset();
    this.paddleNear = { x: 0, y: TABLE_TENNIS.TABLE_HEIGHT + 22, z: TABLE_TENNIS.TABLE_LENGTH / 2 + 6 };
    this.paddleFar = { x: 0, y: TABLE_TENNIS.TABLE_HEIGHT + 22, z: -TABLE_TENNIS.TABLE_LENGTH / 2 - 6 };
    this.paddleHistory = { near: [], far: [] };
    this.resetBallForServe();
    this.emitScore();
  }

  private resetBallForServe(): void {
    this.ball = createIdleBall(this.scoreState.server);
    this.serveHoldElapsedMs = 0;
    this.botServeDelay = 0.85;
    const serverName = this.getSideName(this.scoreState.server);
    this.statusText = `${serverName}'s serve · Flick or tap Serve`;
  }

  private getSideName(side: PlayerSide): string {
    const p = this.room?.players.find((pl) => pl.side === side);
    if (p) return p.name;
    if (this.room?.mode === 'solo' && side === 'far') return 'Bot';
    return side === 'near' ? 'Player 1' : 'Player 2';
  }

  private resolvePlayerSide(player: Player): PlayerSide {
    if (player.side) return player.side;
    return player.seat % 2 === 0 ? 'near' : 'far';
  }

  public onMotion(player: Player, frame: MotionFrame): void {
    const side = this.resolvePlayerSide(player);
    const neutral = player.neutral ?? { beta: 0, gamma: 0, alpha: 0 };
    const relGamma = wrapAngleDiff(frame.gamma, neutral.gamma);
    const relBeta = wrapAngleDiff(frame.beta, neutral.beta);

    // Gentle tilt while idle slides paddle across table width
    const normX = clamp(relGamma / MOTION.FOOTWORK_FULL_WIDTH_DEG, -1, 1);
    const halfW = TABLE_TENNIS.TABLE_WIDTH / 2 + 12;
    const targetX = normX * halfW;
    const targetY = clamp(
      TABLE_TENNIS.TABLE_HEIGHT + 22 - relBeta * 0.35,
      TABLE_TENNIS.TABLE_HEIGHT + 10,
      TABLE_TENNIS.TABLE_HEIGHT + 48
    );

    const paddle = side === 'near' ? this.paddleNear : this.paddleFar;
    paddle.x = targetX;
    paddle.y = targetY;

    this.paddleTilt[side] = {
      face: relBeta,
      yaw: wrapAngleDiff(frame.alpha ?? 0, neutral.alpha ?? 0),
    };

    const samples = this.paddleHistory[side];
    samples.push({ t: frame.t, x: paddle.x, y: paddle.y, z: paddle.z });
    if (samples.length > 30) samples.shift();
  }

  public onSwing(player: Player, swing: Swing): void {
    if (this.isOver() || this.roundPauseTimer > 0) return;
    const side = this.resolvePlayerSide(player);
    this.lastSwingInfo[side] = { t: Date.now(), yaw: swing.yaw };
    this.paddleTilt[side].face = swing.face;

    // Handle serve flick
    if (!this.ball.active && this.ball.isServe && this.scoreState.server === side) {
      this.launchServe(side, clamp(swing.yaw * 1.1, -35, 35));
      return;
    }

    if (!this.ball.active) return;

    // Interpolate paddle position at swing timestamp (accounting for host interpolation buffer)
    const sampleTime = swing.t - (this.room?.mode === 'online' ? INTERPOLATION_DELAY_MS : 0);
    const interpPos =
      interpolatePaddleAt(this.paddleHistory[side], sampleTime) ??
      (side === 'near' ? this.paddleNear : this.paddleFar);

    const paddleRef = side === 'near' ? this.paddleNear : this.paddleFar;
    // Allow hit if ball is on this player's half and within 8 cm of paddle face (plus generous Z timing window)
    const onPlayerHalf = side === 'near' ? this.ball.pos.z > 10 : this.ball.pos.z < -10;
    const closeZ = Math.abs(this.ball.pos.z - paddleRef.z) <= 26;
    const xyDist = Math.hypot(this.ball.pos.x - interpPos.x, this.ball.pos.y - interpPos.y);

    if (
      this.ball.lastHitBy !== side &&
      onPlayerHalf &&
      (checkPaddleHit(this.ball.pos, interpPos) || (closeZ && xyDist <= TABLE_TENNIS.PADDLE_RADIUS + 14))
    ) {
      this.applyHit(side, computeShotVelocity(swing, side, interpPos.x));
    }
  }

  public onTouch(player: Player, touch: Touch): void {
    if (this.isOver() || this.roundPauseTimer > 0) return;
    const side = this.resolvePlayerSide(player);

    if (touch.action === 'move' && typeof touch.x === 'number') {
      const paddle = side === 'near' ? this.paddleNear : this.paddleFar;
      const halfW = TABLE_TENNIS.TABLE_WIDTH / 2 + 12;
      paddle.x = clamp(touch.x, -1, 1) * halfW;
      if (typeof touch.y === 'number') {
        paddle.y = clamp(
          TABLE_TENNIS.TABLE_HEIGHT + 22 - touch.y * 18,
          TABLE_TENNIS.TABLE_HEIGHT + 10,
          TABLE_TENNIS.TABLE_HEIGHT + 48
        );
      }
      return;
    }

    if (!this.ball.active && this.ball.isServe && this.scoreState.server === side) {
      const paddle = side === 'near' ? this.paddleNear : this.paddleFar;
      this.lastSwingInfo[side] = { t: Date.now(), yaw: touch.action === 'backhand' ? -15 : 15 };
      this.launchServe(side, paddle.x * 0.45);
      return;
    }

    if (!this.ball.active) return;

    this.lastSwingInfo[side] = { t: Date.now(), yaw: touch.action === 'backhand' ? -15 : 15 };

    const paddle = side === 'near' ? this.paddleNear : this.paddleFar;
    const onPlayerHalf = side === 'near' ? this.ball.pos.z > 5 : this.ball.pos.z < -5;
    const distXY = Math.hypot(this.ball.pos.x - paddle.x, this.ball.pos.y - paddle.y);
    const distZ = Math.abs(this.ball.pos.z - paddle.z);

    if (this.ball.lastHitBy !== side && onPlayerHalf && distXY <= 26 && distZ <= 34) {
      this.applyHit(side, computeTouchShotVelocity(touch, side, paddle.x));
    }
  }

  public onLocalPointer(nx: number, ny: number): void {
    const halfW = TABLE_TENNIS.TABLE_WIDTH / 2 + 14;
    this.paddleNear.x = clamp(nx, -1, 1) * halfW;
    this.paddleNear.y = clamp(
      TABLE_TENNIS.TABLE_HEIGHT + 24 - ny * 22,
      TABLE_TENNIS.TABLE_HEIGHT + 10,
      TABLE_TENNIS.TABLE_HEIGHT + 50
    );
  }

  public onLocalAction(action: Touch['action']): void {
    const localPlayer: Player = this.room?.players[0] ?? {
      token: 'local',
      name: 'You',
      side: 'near',
      seat: 0,
      connected: true,
      neutral: null,
    };
    this.onTouch({ ...localPlayer, side: 'near' }, { t: Date.now(), action });
  }

  private launchServe(side: PlayerSide, aimX = 0): void {
    const paddle = side === 'near' ? this.paddleNear : this.paddleFar;
    this.ball.pos = {
      x: clamp(paddle.x, -45, 45),
      y: TABLE_TENNIS.TABLE_HEIGHT + 26,
      z: side === 'near' ? TABLE_TENNIS.TABLE_LENGTH / 2 - 14 : -TABLE_TENNIS.TABLE_LENGTH / 2 + 14,
    };
    this.ball.vel = createServeVelocity(side, aimX);
    this.ball.active = true;
    this.ball.lastHitBy = side;
    this.ball.bouncesNear = 0;
    this.ball.bouncesFar = 0;
    this.ball.isServe = true;
    this.ball.serveBouncedServerSide = false;
    this.trailPoints = [];
    this.statusText = 'Rally in play';
    this.callbacks?.onAudio?.({ type: 'hit', intensity: 0.6 });
    this.callbacks?.onVibrate?.(22);
    this.spawnHitSparks(this.ball.pos);
  }

  private applyHit(side: PlayerSide, vel: Vec3): void {
    this.ball.vel = vel;
    this.ball.lastHitBy = side;
    this.ball.isServe = false;
    if (side === 'near') {
      this.ball.bouncesNear = 0;
      this.ball.bouncesFar = 0;
    } else {
      this.ball.bouncesFar = 0;
      this.ball.bouncesNear = 0;
    }
    this.callbacks?.onAudio?.({ type: 'hit', intensity: 0.85 });
    this.callbacks?.onVibrate?.(30);
    this.spawnHitSparks(this.ball.pos);
  }

  public update(dt: number): void {
    if (this.isOver()) return;

    if (this.sparkLife > 0) {
      this.sparkLife = Math.max(0, this.sparkLife - dt * 3.5);
    }

    if (this.roundPauseTimer > 0) {
      this.roundPauseTimer -= dt;
      if (this.roundPauseTimer <= 0) {
        this.resetBallForServe();
        this.emitScore();
      }
      return;
    }

    // Serve state
    if (!this.ball.active) {
      this.serveHoldElapsedMs += dt * 1000;
      // Follow server paddle gently while waiting
      const srvPaddle = this.scoreState.server === 'near' ? this.paddleNear : this.paddleFar;
      this.ball.pos.x = clamp(srvPaddle.x, -45, 45);
      this.ball.pos.y = TABLE_TENNIS.TABLE_HEIGHT + 24;

      if (this.room?.mode === 'solo' && this.scoreState.server === 'far') {
        this.botServeDelay -= dt;
        if (this.botServeDelay <= 0) {
          this.launchServe('far', (Math.random() * 2 - 1) * 28);
        }
      }
      return;
    }

    // Bot update in solo mode
    if (this.room?.mode === 'solo') {
      const botRes = this.bot.update(dt, this.ball, this.paddleFar);
      this.paddleFar.x = botRes.x;
      this.paddleFar.y = botRes.y;
      if (botRes.swingVel) {
        this.lastSwingInfo.far = { t: Date.now(), yaw: botRes.swingVel.x >= 0 ? 14 : -14 };
        this.applyHit('far', botRes.swingVel);
      }
    }

    const outcome = stepBallPhysics(this.ball, dt);
    if (outcome.bouncedOnSide) {
      this.callbacks?.onAudio?.({ type: 'bounce', intensity: 0.5 });
    }

    // Record trail point
    this.trailPoints.push(new THREE.Vector3(this.ball.pos.x, this.ball.pos.y, this.ball.pos.z));
    if (this.trailPoints.length > 22) {
      this.trailPoints.shift();
    }

    if (outcome.pointWinner) {
      this.lastScorer = outcome.pointWinner;
      this.lastScoreSeq += 1;
      this.scoreState = awardTableTennisPoint(this.scoreState, outcome.pointWinner);
      const winnerName = this.getSideName(outcome.pointWinner);
      this.statusText = `${winnerName} scores! (${outcome.reason ?? 'Point'})`;
      this.callbacks?.onAudio?.({
        type: this.scoreState.winner !== null ? 'win' : 'score',
        side: outcome.pointWinner,
      });
      this.callbacks?.onVibrate?.([35, 40, 35]);
      this.emitScore();

      if (this.scoreState.winner === null) {
        this.roundPauseTimer = 1.05;
      }
    }
  }

  private emitScore(): void {
    const score = this.getScore();
    this.callbacks?.onScore?.(score);
  }

  public getScore(): Score {
    const winnerName =
      this.scoreState.winner !== null
        ? this.getSideName(this.scoreState.winner === 0 ? 'near' : 'far')
        : undefined;
    return {
      ...toTableTennisScore(this.scoreState, this.statusText),
      winnerName,
    };
  }

  public isOver(): boolean {
    return this.scoreState.winner !== null;
  }

  public getVisualSnapshot(): GameVisualSnapshot {
    return {
      players: [
        {
          seat: 0,
          side: 'near',
          x: this.paddleNear.x,
          z: TABLE_TENNIS.TABLE_LENGTH / 2 + 40,
          faceTiltDeg: this.paddleTilt.near.face,
          lastSwingTime: this.lastSwingInfo.near.t,
          lastSwingYaw: this.lastSwingInfo.near.yaw,
          isWaiting: !this.ball.active && this.scoreState.server !== 'near',
        },
        {
          seat: 1,
          side: 'far',
          x: this.paddleFar.x,
          z: -TABLE_TENNIS.TABLE_LENGTH / 2 - 40,
          faceTiltDeg: this.paddleTilt.far.face,
          lastSwingTime: this.lastSwingInfo.far.t,
          lastSwingYaw: this.lastSwingInfo.far.yaw,
          isWaiting: !this.ball.active && this.scoreState.server !== 'far',
        },
      ],
      lastScorer: this.lastScorer,
      lastScoreSeq: this.lastScoreSeq,
      rallyState: this.statusText,
    };
  }

  private spawnHitSparks(pos: Vec3): void {
    if (!this.sparkGroup) return;
    this.sparkGroup.position.set(pos.x, pos.y, pos.z);
    this.sparkLife = 1.0;
  }

  public render(scene: THREE.Scene): void {
    if (!this.rootGroup) {
      this.buildScene(scene);
    }

    if (this.ballMesh) {
      this.ballMesh.position.set(this.ball.pos.x, this.ball.pos.y, this.ball.pos.z);
    }

    if (this.nearPaddleMesh) {
      this.nearPaddleMesh.position.set(this.paddleNear.x, this.paddleNear.y, this.paddleNear.z);
      this.nearPaddleMesh.rotation.x = clamp(-this.paddleTilt.near.face * 0.015, -0.5, 0.5);
      this.nearPaddleMesh.rotation.z = clamp(-this.paddleNear.x * 0.004, -0.35, 0.35);
    }

    if (this.farPaddleMesh) {
      this.farPaddleMesh.position.set(this.paddleFar.x, this.paddleFar.y, this.paddleFar.z);
      this.farPaddleMesh.rotation.x = clamp(this.paddleTilt.far.face * 0.015, -0.5, 0.5);
    }

    if (this.trailLine && this.trailPoints.length >= 2) {
      this.trailLine.geometry.setFromPoints(this.trailPoints);
      this.trailLine.visible = this.ball.active;
    } else if (this.trailLine) {
      this.trailLine.visible = false;
    }

    if (this.sparkGroup) {
      this.sparkGroup.visible = this.sparkLife > 0.02;
      const scale = 1 + (1 - this.sparkLife) * 2.2;
      this.sparkGroup.scale.setScalar(scale);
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

    // Table top (274 x 152.5 cm)
    const tableGeo = new THREE.BoxGeometry(TABLE_TENNIS.TABLE_WIDTH, 4, TABLE_TENNIS.TABLE_LENGTH);
    const tableMat = new THREE.MeshStandardMaterial({
      color: 0x0b122b,
      roughness: 0.35,
      metalness: 0.25,
    });
    const tableMesh = new THREE.Mesh(tableGeo, tableMat);
    tableMesh.position.set(0, TABLE_TENNIS.TABLE_HEIGHT - 2, 0);
    tableMesh.receiveShadow = true;
    group.add(tableMesh);

    // Neon table edge outline & centerline
    const edges = new THREE.EdgesGeometry(tableGeo);
    const edgeMat = new THREE.LineBasicMaterial({ color: 0x00f0ff });
    const edgeLines = new THREE.LineSegments(edges, edgeMat);
    edgeLines.position.copy(tableMesh.position);
    group.add(edgeLines);

    const centerLineGeo = new THREE.PlaneGeometry(1.5, TABLE_TENNIS.TABLE_LENGTH);
    const centerLineMat = new THREE.MeshBasicMaterial({
      color: 0x00f0ff,
      transparent: true,
      opacity: 0.4,
      side: THREE.DoubleSide,
    });
    const centerLine = new THREE.Mesh(centerLineGeo, centerLineMat);
    centerLine.rotation.x = -Math.PI / 2;
    centerLine.position.set(0, TABLE_TENNIS.TABLE_HEIGHT + 0.15, 0);
    group.add(centerLine);

    // Net (15.25 cm high)
    const netGeo = new THREE.PlaneGeometry(TABLE_TENNIS.TABLE_WIDTH + 10, TABLE_TENNIS.NET_HEIGHT);
    const netMat = new THREE.MeshBasicMaterial({
      color: 0xff2bd6,
      transparent: true,
      opacity: 0.28,
      side: THREE.DoubleSide,
    });
    const netMesh = new THREE.Mesh(netGeo, netMat);
    netMesh.position.set(0, TABLE_TENNIS.TABLE_HEIGHT + TABLE_TENNIS.NET_HEIGHT / 2, 0);
    group.add(netMesh);

    const netTopGeo = new THREE.BoxGeometry(TABLE_TENNIS.TABLE_WIDTH + 10, 1.4, 1.4);
    const netTopMat = new THREE.MeshBasicMaterial({ color: 0xff62e4 });
    const netTop = new THREE.Mesh(netTopGeo, netTopMat);
    netTop.position.set(0, TABLE_TENNIS.TABLE_HEIGHT + TABLE_TENNIS.NET_HEIGHT, 0);
    group.add(netTop);

    // Ball
    const ballGeo = new THREE.SphereGeometry(TABLE_TENNIS.BALL_RADIUS, 20, 20);
    const ballMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      emissive: 0x00f0ff,
      emissiveIntensity: 1.35,
      roughness: 0.15,
    });
    this.ballMesh = new THREE.Mesh(ballGeo, ballMat);
    this.ballMesh.castShadow = true;
    group.add(this.ballMesh);

    // Ball light trail
    const trailGeo = new THREE.BufferGeometry();
    const trailMat = new THREE.LineBasicMaterial({
      color: 0x00f0ff,
      transparent: true,
      opacity: 0.72,
    });
    this.trailLine = new THREE.Line(trailGeo, trailMat);
    group.add(this.trailLine);

    // Paddles
    this.nearPaddleMesh = this.createPaddleMesh(0x00f0ff);
    this.farPaddleMesh = this.createPaddleMesh(0xff2bd6);
    group.add(this.nearPaddleMesh);
    group.add(this.farPaddleMesh);

    // Hit sparks ring
    this.sparkGroup = new THREE.Group();
    const sparkGeo = new THREE.RingGeometry(4, 7, 16);
    const sparkMat = new THREE.MeshBasicMaterial({
      color: 0x00f0ff,
      transparent: true,
      opacity: 0.85,
      side: THREE.DoubleSide,
    });
    this.sparkGroup.add(new THREE.Mesh(sparkGeo, sparkMat));
    this.sparkGroup.visible = false;
    group.add(this.sparkGroup);

    this.rootGroup = group;
    scene.add(group);
  }

  private createPaddleMesh(color: number): THREE.Group {
    const paddle = new THREE.Group();
    const bladeGeo = new THREE.CylinderGeometry(8.5, 8.5, 1.4, 24);
    const bladeMat = new THREE.MeshStandardMaterial({
      color: 0x101730,
      emissive: color,
      emissiveIntensity: 0.55,
      roughness: 0.3,
    });
    const blade = new THREE.Mesh(bladeGeo, bladeMat);
    blade.rotation.x = Math.PI / 2;
    paddle.add(blade);

    const rimGeo = new THREE.TorusGeometry(8.5, 0.55, 8, 28);
    const rimMat = new THREE.MeshBasicMaterial({ color });
    const rim = new THREE.Mesh(rimGeo, rimMat);
    paddle.add(rim);

    const handleGeo = new THREE.CylinderGeometry(1.4, 1.7, 9, 10);
    const handleMat = new THREE.MeshStandardMaterial({ color: 0x1c2544 });
    const handle = new THREE.Mesh(handleGeo, handleMat);
    handle.position.set(0, -12, 0);
    paddle.add(handle);

    return paddle;
  }
}
