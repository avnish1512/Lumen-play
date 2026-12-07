import * as THREE from 'three';
import { BOWLING } from '../../../shared/constants.js';
import type {
  GameCallbacks,
  GameVisualSnapshot,
  LumenGame,
  PlayerVisualState,
} from '../../../shared/gameInterface.js';
import type {
  Difficulty,
  GameId,
  Mode,
  MotionFrame,
  Player,
  Room,
  Score,
  Swing,
  Touch,
} from '../../../shared/types.js';
import { clamp, wrapAngleDiff } from '../../shared/motion.js';
import { BowlingBot } from './bot.js';
import { BowlingPhysicsWorld } from './physics.js';
import {
  calculateBowlingFrames,
  createBowlingCard,
  toBowlingPlayerScore,
  type BowlingCardState,
} from './scoring.js';

type BowlingPhase = 'aiming' | 'rolling' | 'settling' | 'ended';

export class BowlingGame implements LumenGame {
  public readonly id: GameId = 'bowling';
  public readonly minPlayers = 1;
  public readonly maxPlayers = 4;
  public readonly modes: Array<Mode> = ['solo', 'couch', 'online'];

  private room!: Room;
  private callbacks?: GameCallbacks;
  private difficulty: Difficulty = 'medium';
  private bot = new BowlingBot('medium');
  private physics = new BowlingPhysicsWorld();

  private cards: BowlingCardState[] = [];
  private turnIndex = 0;
  private standingMask: boolean[] = Array(10).fill(true);
  private phase: BowlingPhase = 'aiming';

  private aimX = 0;
  private aimAngleDeg = 0;
  private activeCurve = 0;
  private rollElapsed = 0;
  private settleElapsed = 0;
  private botThinkTimer = 1.0;
  private statusText = 'Hold still, then flick to bowl!';
  private lastThrowInfo: Record<number, { t: number; yaw: number }> = {};
  private lastScorer: 'near' | 'far' | null = null;
  private lastScoreSeq = 0;

  // Three.js objects
  private rootGroup: THREE.Group | null = null;
  private ballMesh: THREE.Mesh | null = null;
  private pinMeshes: THREE.Mesh[] = [];
  private aimLine: THREE.Line | null = null;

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

    const humanPlayers = this.room?.players ?? [];
    if (this.room?.mode === 'solo') {
      const p0Name = humanPlayers[0]?.name || 'You';
      this.cards = [
        createBowlingCard(0, p0Name),
        createBowlingCard(1, 'Bot'),
      ];
    } else if (humanPlayers.length > 0) {
      this.cards = humanPlayers.slice(0, BOWLING.MAX_PLAYERS).map((p, idx) =>
        createBowlingCard(p.seat ?? idx, p.name)
      );
    } else {
      this.cards = [createBowlingCard(0, 'Player 1')];
    }

    this.turnIndex = 0;
    this.standingMask = Array(10).fill(true);
    this.physics.resetPins(this.standingMask);
    this.physics.parkBall(0);
    this.aimX = 0;
    this.aimAngleDeg = 0;
    this.activeCurve = 0;
    this.phase = 'aiming';
    this.botThinkTimer = 1.0;
    this.updateStatusForCurrentTurn();
    this.emitScore();
  }

  private isBotTurn(): boolean {
    return this.room?.mode === 'solo' && this.turnIndex === 1;
  }

  private getCurrentCard(): BowlingCardState {
    return this.cards[this.turnIndex] ?? this.cards[0];
  }

  private isCurrentTurnPlayer(player: Player): boolean {
    const current = this.getCurrentCard();
    return player.seat === current.seat || this.cards.length === 1;
  }

  private updateStatusForCurrentTurn(): void {
    const current = this.getCurrentCard();
    const calc = calculateBowlingFrames(current.rolls);
    this.statusText = `${current.name}'s turn · Frame ${calc.currentFrame} (Ball ${calc.rollInFrame})`;
  }

  public onMotion(player: Player, frame: MotionFrame): void {
    if (this.phase !== 'aiming' || !this.isCurrentTurnPlayer(player)) return;
    const neutral = player.neutral ?? { beta: 0, gamma: 0, alpha: 0 };
    const relGamma = wrapAngleDiff(frame.gamma, neutral.gamma);
    const relAlpha = wrapAngleDiff(frame.alpha ?? 0, neutral.alpha ?? 0);

    this.aimX = clamp((relGamma / 30) * 35, -38, 38);
    this.aimAngleDeg = clamp(relAlpha !== 0 ? -relAlpha * 0.45 : -relGamma * 0.35, -14, 14);
    this.physics.parkBall(this.aimX);
  }

  public onSwing(player: Player, swing: Swing): void {
    if (this.phase !== 'aiming' || !this.isCurrentTurnPlayer(player)) return;
    const powerNorm = clamp((swing.speed - 10) / 26, 0, 1);
    const speed =
      BOWLING.MIN_THROW_SPEED +
      powerNorm * (BOWLING.MAX_THROW_SPEED - BOWLING.MIN_THROW_SPEED);
    const aim = clamp(-swing.yaw * 0.45 + this.aimAngleDeg, -15, 15);
    const curve = clamp(swing.spin ?? 0, -12, 12);
    this.throwBall(this.aimX, speed, aim, curve);
  }

  public onTouch(player: Player, touch: Touch): void {
    if (this.phase !== 'aiming' || !this.isCurrentTurnPlayer(player)) return;

    if (touch.action === 'move' && typeof touch.x === 'number') {
      this.aimX = clamp(touch.x * 38, -38, 38);
      if (typeof touch.y === 'number') {
        this.aimAngleDeg = clamp(touch.y * 12, -14, 14);
      }
      this.physics.parkBall(this.aimX);
      return;
    }

    if (touch.action === 'throw' || touch.action === 'forehand' || touch.action === 'strike') {
      const speed =
        typeof touch.power === 'number'
          ? clamp(touch.power, BOWLING.MIN_THROW_SPEED, BOWLING.MAX_THROW_SPEED)
          : 860;
      const curve = typeof touch.curve === 'number' ? clamp(touch.curve, -10, 10) : 0;
      this.throwBall(this.aimX, speed, this.aimAngleDeg, curve);
    }
  }

  public onLocalPointer(nx: number, ny: number): void {
    if (this.phase !== 'aiming' || this.isBotTurn()) return;
    this.aimX = clamp(nx * 36, -38, 38);
    this.aimAngleDeg = clamp(-ny * 10, -12, 12);
    this.physics.parkBall(this.aimX);
  }

  public onLocalAction(action: Touch['action']): void {
    if (this.phase !== 'aiming' || this.isBotTurn()) return;
    if (action === 'throw' || action === 'forehand' || action === 'strike') {
      this.throwBall(this.aimX, 880, this.aimAngleDeg, -2.5);
    }
  }

  private throwBall(xCm: number, speedCm: number, aimAngleDeg: number, spin: number): void {
    const activeSeat = this.getCurrentCard().seat;
    this.lastThrowInfo[activeSeat] = { t: Date.now(), yaw: aimAngleDeg };
    this.activeCurve = spin;
    this.rollElapsed = 0;
    this.settleElapsed = 0;
    this.phase = 'rolling';
    this.physics.launchBall(xCm, speedCm, aimAngleDeg, spin);
    this.statusText = `${this.getCurrentCard().name} bowls!`;
    this.callbacks?.onAudio?.({ type: 'roll' });
    this.callbacks?.onVibrate?.(35);
  }

  public update(dt: number): void {
    if (this.phase === 'ended') return;

    if (this.phase === 'aiming') {
      if (this.isBotTurn()) {
        this.botThinkTimer -= dt;
        if (this.botThinkTimer <= 0) {
          const plan = this.bot.planThrow(
            this.standingMask,
            this.physics.getTrianglePositionsCm()
          );
          this.throwBall(plan.xCm, plan.speedCm, plan.aimAngleDeg, plan.spin);
        }
      }
      return;
    }

    this.physics.step(dt, this.activeCurve);

    if (this.phase === 'rolling') {
      this.rollElapsed += dt;
      const ball = this.physics.getBallPose();
      // Ball reached pin deck or backstop or rolled long enough
      if (ball.z < -BOWLING.LANE_LENGTH + 40 || this.rollElapsed > 3.6) {
        this.phase = 'settling';
        this.settleElapsed = 0;
      }
    } else if (this.phase === 'settling') {
      this.settleElapsed += dt;
      if (
        (this.settleElapsed > 1.1 && this.physics.arePinsSettled()) ||
        this.settleElapsed >= BOWLING.SETTLE_MAX_SECONDS
      ) {
        this.finishRoll();
      }
    }
  }

  private finishRoll(): void {
    const current = this.getCurrentCard();
    const prevCalc = calculateBowlingFrames(current.rolls);
    const { knocked, nextMask } = this.physics.countKnockedSinceMask();
    current.rolls.push(knocked);

    if (knocked === 10 && prevCalc.rollInFrame === 1) {
      this.lastScorer = 'near';
      this.lastScoreSeq += 1;
      this.callbacks?.onAudio?.({ type: 'strike' });
      this.callbacks?.onVibrate?.([45, 40, 65]);
      this.statusText = `${current.name}: STRIKE!`;
    } else if (knocked > 0) {
      this.callbacks?.onAudio?.({ type: 'pins', count: knocked });
      this.callbacks?.onVibrate?.(30);
      this.statusText = `${current.name} knocked ${knocked} pin${knocked === 1 ? '' : 's'}!`;
    } else {
      this.callbacks?.onAudio?.({ type: 'fault' });
      this.statusText = `${current.name}: Gutter!`;
    }

    const nextCalc = calculateBowlingFrames(current.rolls);

    // Check if the player's frame ended (or game complete for this player)
    const frameAdvanced =
      nextCalc.complete || nextCalc.currentFrame !== prevCalc.currentFrame;

    if (frameAdvanced) {
      // Advance turn to next player who isn't complete
      this.standingMask = Array(10).fill(true);
      let foundNext = false;
      for (let offset = 1; offset <= this.cards.length; offset++) {
        const candidateIdx = (this.turnIndex + offset) % this.cards.length;
        if (!calculateBowlingFrames(this.cards[candidateIdx].rolls).complete) {
          this.turnIndex = candidateIdx;
          foundNext = true;
          break;
        }
      }
      if (!foundNext) {
        this.phase = 'ended';
        this.callbacks?.onAudio?.({ type: 'win' });
        this.emitScore();
        return;
      }
    } else {
      // Same player's next roll in same frame (or 10th frame bonus rack reset)
      const allDown = nextMask.every((s) => !s);
      this.standingMask = allDown ? Array(10).fill(true) : nextMask;
    }

    this.physics.resetPins(this.standingMask);
    this.physics.parkBall(0);
    this.aimX = 0;
    this.aimAngleDeg = 0;
    this.phase = 'aiming';
    this.botThinkTimer = 0.95;
    this.updateStatusForCurrentTurn();
    this.emitScore();
  }

  private emitScore(): void {
    this.callbacks?.onScore?.(this.getScore());
  }

  public getScore(): Score {
    const bowlingCards = this.cards.map((c) => toBowlingPlayerScore(c));
    const current = this.getCurrentCard();
    const calc = calculateBowlingFrames(current.rolls);
    const allComplete = this.cards.every((c) => calculateBowlingFrames(c.rolls).complete);

    let winner: number | null = null;
    let winnerName: string | undefined;
    if (allComplete) {
      let bestIdx = 0;
      let bestTotal = -1;
      bowlingCards.forEach((card, idx) => {
        if (card.total > bestTotal) {
          bestTotal = card.total;
          bestIdx = idx;
        }
      });
      winner = bestIdx;
      winnerName = bowlingCards[bestIdx]?.name;
    }

    return {
      points: bowlingCards.map((c) => c.total),
      turnSeat: current.seat,
      frame: calc.currentFrame,
      rollInFrame: calc.rollInFrame,
      winner,
      winnerName,
      bowlingCards,
      statusText: this.statusText,
    };
  }

  public isOver(): boolean {
    return this.phase === 'ended';
  }

  public getVisualSnapshot(): GameVisualSnapshot {
    const players: PlayerVisualState[] = this.cards.map((card, idx) => {
      const isTurn = idx === this.turnIndex;
      const throwInfo = this.lastThrowInfo[card.seat];
      return {
        seat: card.seat,
        side: 'near',
        x: isTurn ? this.aimX : (idx - (this.cards.length - 1) / 2) * 52,
        z: isTurn ? 140 : 195,
        faceTiltDeg: isTurn ? this.aimAngleDeg : 0,
        lastSwingTime: throwInfo?.t ?? 0,
        lastSwingYaw: throwInfo?.yaw ?? 0,
        isWaiting: !isTurn,
      };
    });
    return {
      players,
      lastScorer: this.lastScorer,
      lastScoreSeq: this.lastScoreSeq,
      rallyState: this.statusText,
    };
  }

  public render(scene: THREE.Scene): void {
    if (!this.rootGroup) {
      this.buildScene(scene);
    }

    const ball = this.physics.getBallPose();
    if (this.ballMesh) {
      this.ballMesh.position.set(ball.x, ball.y, ball.z);
      this.ballMesh.quaternion.set(ball.qx, ball.qy, ball.qz, ball.qw);
    }

    const pins = this.physics.getPinPoses();
    for (let i = 0; i < this.pinMeshes.length; i++) {
      const mesh = this.pinMeshes[i];
      const pose = pins[i];
      if (!pose) continue;
      mesh.visible = pose.y > -100;
      mesh.position.set(pose.x, pose.y, pose.z);
      mesh.quaternion.set(pose.qx, pose.qy, pose.qz, pose.qw);
    }

    if (this.aimLine) {
      this.aimLine.visible = this.phase === 'aiming' && !this.isBotTurn();
      const rad = (this.aimAngleDeg * Math.PI) / 180;
      const len = 460;
      const pts = [
        new THREE.Vector3(this.aimX, 2, 95),
        new THREE.Vector3(this.aimX + Math.sin(rad) * len, 2, 95 - Math.cos(rad) * len),
      ];
      this.aimLine.geometry.setFromPoints(pts);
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

    // Lane deck
    const laneGeo = new THREE.BoxGeometry(BOWLING.LANE_WIDTH, 4, BOWLING.LANE_LENGTH + 280);
    const laneMat = new THREE.MeshStandardMaterial({
      color: 0x0b1024,
      roughness: 0.18,
      metalness: 0.3,
    });
    const lane = new THREE.Mesh(laneGeo, laneMat);
    lane.position.set(0, -2, -BOWLING.LANE_LENGTH / 2 + 40);
    lane.receiveShadow = true;
    group.add(lane);

    // Neon gutters
    const gutterMat = new THREE.MeshBasicMaterial({ color: 0x7b61ff });
    for (const side of [-1, 1]) {
      const rail = new THREE.Mesh(
        new THREE.BoxGeometry(3, 4, BOWLING.LANE_LENGTH + 280),
        gutterMat
      );
      rail.position.set(side * (BOWLING.LANE_WIDTH / 2 + 3), 0, -BOWLING.LANE_LENGTH / 2 + 40);
      group.add(rail);
    }

    // Foul line
    const foulLine = new THREE.Mesh(
      new THREE.PlaneGeometry(BOWLING.LANE_WIDTH, 2.5),
      new THREE.MeshBasicMaterial({ color: 0xff2bd6, side: THREE.DoubleSide })
    );
    foulLine.rotation.x = -Math.PI / 2;
    foulLine.position.set(0, 0.25, 45);
    group.add(foulLine);

    // Ball (21.6 cm diameter)
    this.ballMesh = new THREE.Mesh(
      new THREE.SphereGeometry(BOWLING.BALL_RADIUS, 24, 24),
      new THREE.MeshStandardMaterial({
        color: 0x111936,
        emissive: 0x00f0ff,
        emissiveIntensity: 1.1,
        roughness: 0.15,
      })
    );
    this.ballMesh.castShadow = true;
    group.add(this.ballMesh);

    // Aim guide line
    this.aimLine = new THREE.Line(
      new THREE.BufferGeometry(),
      new THREE.LineBasicMaterial({ color: 0x00f0ff, transparent: true, opacity: 0.75 })
    );
    group.add(this.aimLine);

    // 10 Pins (38.1 cm tall)
    const pinGeo = new THREE.CylinderGeometry(
      BOWLING.PIN_RADIUS * 0.6,
      BOWLING.PIN_RADIUS,
      BOWLING.PIN_HEIGHT,
      14
    );
    const pinMat = new THREE.MeshStandardMaterial({
      color: 0xf4f8ff,
      emissive: 0xff2bd6,
      emissiveIntensity: 0.38,
      roughness: 0.22,
    });

    this.pinMeshes = [];
    for (let i = 0; i < 10; i++) {
      const mesh = new THREE.Mesh(pinGeo, pinMat);
      this.pinMeshes.push(mesh);
      group.add(mesh);
    }

    this.rootGroup = group;
    scene.add(group);
  }
}
