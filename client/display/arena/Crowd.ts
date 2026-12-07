import * as THREE from 'three';
import type { PlayerSide } from '../../../shared/types.js';
import type { StandTierSpec } from './Arena.js';

interface SpectatorData {
  baseX: number;
  baseY: number;
  baseZ: number;
  rotY: number;
  phase: number;
  scale: number;
  side: PlayerSide;
}

const CROWD_PALETTE = [
  0x00f0ff, // electric cyan
  0xff2bd6, // neon magenta
  0x7b61ff, // violet
  0xffd166, // gold
  0x22f59e, // mint
  0xff5c7c, // coral
] as const;

const MATRIX_UPDATE_INTERVAL = 1 / 15; // 15 Hz

export class Crowd {
  public readonly mesh: THREE.InstancedMesh;
  private spectators: SpectatorData[] = [];
  private geometry: THREE.BufferGeometry;
  private material: THREE.Material;
  private dummy = new THREE.Object3D();

  private elapsed = 0;
  private accumulator = 0;
  private reactionSide: PlayerSide | null = null;
  private reactionTimer = 0;

  constructor(standTiers: StandTierSpec[], targetCount = 720) {
    const count = Math.max(600, Math.min(800, targetCount));

    // Low-poly rounded spectator figure (single merged Capsule-like Sphere)
    this.geometry = new THREE.SphereGeometry(6.2, 8, 6);
    this.geometry.scale(0.88, 1.25, 0.88);
    this.material = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      roughness: 0.65,
      metalness: 0.08,
    });

    this.mesh = new THREE.InstancedMesh(this.geometry, this.material, count);
    this.mesh.castShadow = false;
    this.mesh.receiveShadow = false;

    const perTier = Math.floor(count / Math.max(1, standTiers.length));
    const color = new THREE.Color();

    for (let i = 0; i < count; i++) {
      const tier = standTiers[Math.min(standTiers.length - 1, Math.floor(i / Math.max(1, perTier)))];
      const jitterU = (Math.random() - 0.5) * 0.92;
      const jitterV = (Math.random() - 0.5) * 0.55;

      let baseX = tier.x;
      let baseZ = tier.z;
      let rotY = 0;

      if (tier.facing === 'left') {
        baseX = tier.x + jitterV * tier.width;
        baseZ = tier.z + jitterU * tier.depth;
        rotY = Math.PI / 2;
      } else if (tier.facing === 'right') {
        baseX = tier.x + jitterV * tier.width;
        baseZ = tier.z + jitterU * tier.depth;
        rotY = -Math.PI / 2;
      } else {
        baseX = tier.x + jitterU * tier.width;
        baseZ = tier.z + jitterV * tier.depth;
        rotY = 0;
      }

      const side: PlayerSide = baseZ >= 0 ? 'near' : 'far';
      this.spectators.push({
        baseX,
        baseY: tier.y + 6.5,
        baseZ,
        rotY,
        phase: Math.random() * Math.PI * 2,
        scale: 0.9 + Math.random() * 0.22,
        side,
      });

      color.setHex(CROWD_PALETTE[i % CROWD_PALETTE.length]);
      this.mesh.setColorAt(i, color);
    }

    if (this.mesh.instanceColor) {
      this.mesh.instanceColor.needsUpdate = true;
    }

    // Populate initial matrices immediately
    this.updateMatrices();
  }

  public react(scoringSide: PlayerSide): void {
    this.reactionSide = scoringSide;
    this.reactionTimer = 1.0; // bounce higher for 1 second, then settle
  }

  public update(dt: number): void {
    this.elapsed += dt;
    if (this.reactionTimer > 0) {
      this.reactionTimer = Math.max(0, this.reactionTimer - dt);
      if (this.reactionTimer === 0) {
        this.reactionSide = null;
      }
    }

    this.accumulator += dt;
    if (this.accumulator >= MATRIX_UPDATE_INTERVAL) {
      this.accumulator %= MATRIX_UPDATE_INTERVAL;
      this.updateMatrices();
    }
  }

  private updateMatrices(): void {
    const reactStrength = this.reactionTimer > 0 ? Math.sin(this.reactionTimer * Math.PI) : 0;

    for (let i = 0; i < this.spectators.length; i++) {
      const s = this.spectators[i];
      const idleBob = Math.sin(this.elapsed * 3.1 + s.phase) * 1.4;
      const isCelebrating = this.reactionSide === s.side && reactStrength > 0;
      const cheerBob = isCelebrating
        ? Math.abs(Math.sin(this.elapsed * 14 + s.phase)) * 10.5 * reactStrength
        : 0;

      this.dummy.position.set(s.baseX, s.baseY + idleBob + cheerBob, s.baseZ);
      this.dummy.rotation.set(0, s.rotY, 0);
      this.dummy.scale.setScalar(s.scale);
      this.dummy.updateMatrix();
      this.mesh.setMatrixAt(i, this.dummy.matrix);
    }
    this.mesh.instanceMatrix.needsUpdate = true;
  }

  public dispose(): void {
    this.geometry.dispose();
    this.material.dispose();
  }
}
