import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import type { GameId, PlayerSide } from '../../../shared/types.js';

export type MascotState =
  | 'idle'
  | 'ready'
  | 'forehand'
  | 'backhand'
  | 'celebrate'
  | 'slump';

interface PoseTargets {
  bodyY: number;
  bodyPitch: number;
  bodyYaw: number;
  leftArmX: number;
  leftArmZ: number;
  rightArmX: number;
  rightArmY: number;
  rightArmZ: number;
}

const STATE_POSES: Record<MascotState, PoseTargets> = {
  idle: {
    bodyY: 0,
    bodyPitch: 0,
    bodyYaw: 0,
    leftArmX: 0.25,
    leftArmZ: 0.35,
    rightArmX: 0.25,
    rightArmY: 0,
    rightArmZ: -0.35,
  },
  ready: {
    bodyY: -1.5,
    bodyPitch: 0.16,
    bodyYaw: 0,
    leftArmX: -0.55,
    leftArmZ: 0.48,
    rightArmX: -0.7,
    rightArmY: 0.15,
    rightArmZ: -0.42,
  },
  forehand: {
    bodyY: 1,
    bodyPitch: 0.2,
    bodyYaw: 0.45,
    leftArmX: -0.3,
    leftArmZ: 0.65,
    rightArmX: -1.35,
    rightArmY: 0.9,
    rightArmZ: -0.25,
  },
  backhand: {
    bodyY: 1,
    bodyPitch: 0.18,
    bodyYaw: -0.45,
    leftArmX: -0.4,
    leftArmZ: 0.5,
    rightArmX: -1.2,
    rightArmY: -0.95,
    rightArmZ: 0.35,
  },
  celebrate: {
    bodyY: 8,
    bodyPitch: -0.1,
    bodyYaw: 0,
    leftArmX: -2.4,
    leftArmZ: 0.45,
    rightArmX: -2.4,
    rightArmY: 0,
    rightArmZ: -0.45,
  },
  slump: {
    bodyY: -4.5,
    bodyPitch: 0.38,
    bodyYaw: 0,
    leftArmX: 0.4,
    leftArmZ: 0.2,
    rightArmX: 0.4,
    rightArmY: 0,
    rightArmZ: -0.2,
  },
};

const BLEND_DURATION_S = 0.12; // 120 ms state blend

function createNameTagSprite(label: string, accentHex: string): {
  sprite: THREE.Sprite;
  texture: THREE.CanvasTexture;
} {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 64;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.clearRect(0, 0, 256, 64);
    ctx.fillStyle = 'rgba(10, 14, 30, 0.88)';
    ctx.strokeStyle = accentHex;
    ctx.lineWidth = 4;

    const r = 18;
    ctx.beginPath();
    ctx.roundRect(10, 8, 236, 48, r);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = '#ffffff';
    ctx.font = '700 24px Inter, Segoe UI, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(label.slice(0, 16), 128, 33);
  }

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  const material = new THREE.SpriteMaterial({ map: texture, transparent: true, depthTest: false });
  const sprite = new THREE.Sprite(material);
  sprite.scale.set(44, 11, 1);
  return { sprite, texture };
}

export interface PlayerRigOptions {
  label: string;
  side: PlayerSide;
  gameId: GameId;
  accentColor: number;
  glbModelUrl?: string; // Optional path under /assets/characters/
}

export class PlayerRig {
  public readonly root = new THREE.Group();
  private bodyPivot = new THREE.Group();
  private visualRoot = new THREE.Group();
  private leftArmPivot = new THREE.Group();
  private rightArmPivot = new THREE.Group();
  private racketGroup = new THREE.Group();
  private nameSprite: THREE.Sprite;
  private nameTex: THREE.CanvasTexture;

  private state: MascotState = 'ready';
  private stateTimer = 0;
  private autoReturnState: MascotState = 'ready';
  private elapsed = Math.random() * 5;
  private faceTiltDeg = 0;
  private currentPose: PoseTargets = { ...STATE_POSES.ready };

  private geometries: THREE.BufferGeometry[] = [];
  private materials: THREE.Material[] = [];

  constructor(options: PlayerRigOptions) {
    const accentHex = `#${options.accentColor.toString(16).padStart(6, '0')}`;
    this.buildProceduralRig(options.accentColor, options.gameId);

    const tag = createNameTagSprite(options.label, accentHex);
    this.nameSprite = tag.sprite;
    this.nameTex = tag.texture;
    this.nameSprite.position.set(0, 56, 0);
    this.root.add(this.nameSprite);

    // Face opponent across table/lane
    this.root.rotation.y = options.side === 'near' ? 0 : Math.PI;

    if (options.glbModelUrl) {
      this.loadGlbCharacter(options.glbModelUrl);
    }
  }

  /**
   * Ready-to-use loader for custom .glb character models in assets/characters/.
   */
  public async loadGlbCharacter(url: string): Promise<void> {
    try {
      const loader = new GLTFLoader();
      const gltf = await loader.loadAsync(url);
      this.visualRoot.clear();
      gltf.scene.scale.setScalar(18);
      this.visualRoot.add(gltf.scene);
    } catch {
      // Fall back cleanly to procedural mascot if .glb asset isn't present
    }
  }

  private buildProceduralRig(accentColor: number, gameId: GameId): void {
    this.bodyPivot.position.set(0, 22, 0);
    this.root.add(this.bodyPivot);
    this.bodyPivot.add(this.visualRoot);

    const bodyGeo = new THREE.SphereGeometry(14.5, 16, 12);
    bodyGeo.scale(1, 1.28, 0.94);
    this.geometries.push(bodyGeo);

    const bodyMat = new THREE.MeshStandardMaterial({
      color: 0xeef3ff,
      roughness: 0.45,
      metalness: 0.08,
    });
    this.materials.push(bodyMat);

    const bodyMesh = new THREE.Mesh(bodyGeo, bodyMat);
    bodyMesh.castShadow = false;
    this.visualRoot.add(bodyMesh);

    // Neon headband / visor strip
    const bandGeo = new THREE.TorusGeometry(13.2, 1.5, 8, 24);
    this.geometries.push(bandGeo);
    const bandMat = new THREE.MeshStandardMaterial({
      color: accentColor,
      emissive: accentColor,
      emissiveIntensity: 0.65,
      roughness: 0.3,
    });
    this.materials.push(bandMat);
    const band = new THREE.Mesh(bandGeo, bandMat);
    band.rotation.x = Math.PI / 2;
    band.position.y = 8;
    this.visualRoot.add(band);

    // Big expressive eyes facing -Z (forward)
    const eyeGeo = new THREE.SphereGeometry(2.1, 10, 8);
    this.geometries.push(eyeGeo);
    const eyeMat = new THREE.MeshBasicMaterial({ color: 0x0b1024 });
    this.materials.push(eyeMat);
    for (const sx of [-4.2, 4.2]) {
      const eye = new THREE.Mesh(eyeGeo, eyeMat);
      eye.position.set(sx, 4, -12.6);
      this.visualRoot.add(eye);
    }

    // Left & Right cylinder arms
    const armGeo = new THREE.CylinderGeometry(2.6, 2.2, 14, 10);
    armGeo.translate(0, -6, 0);
    this.geometries.push(armGeo);

    const armMat = new THREE.MeshStandardMaterial({
      color: 0xd9e4ff,
      roughness: 0.5,
    });
    this.materials.push(armMat);

    this.leftArmPivot.position.set(-14.5, 4, 0);
    this.leftArmPivot.add(new THREE.Mesh(armGeo, armMat));
    this.bodyPivot.add(this.leftArmPivot);

    this.rightArmPivot.position.set(14.5, 4, 0);
    this.rightArmPivot.add(new THREE.Mesh(armGeo, armMat));
    this.bodyPivot.add(this.rightArmPivot);

    // Racket / paddle held by right arm
    this.racketGroup.position.set(0, -12, -4);
    const handleGeo = new THREE.CylinderGeometry(1.1, 1.3, 8, 8);
    const bladeGeo = new THREE.CylinderGeometry(
      gameId === 'bowling' ? 5.5 : 7,
      gameId === 'bowling' ? 5.5 : 7,
      1.4,
      16
    );
    this.geometries.push(handleGeo, bladeGeo);
    const bladeMat = new THREE.MeshStandardMaterial({
      color: 0x11172f,
      emissive: accentColor,
      emissiveIntensity: 0.7,
      roughness: 0.3,
    });
    this.materials.push(bladeMat);

    if (gameId !== 'bowling') {
      const handle = new THREE.Mesh(handleGeo, armMat);
      handle.rotation.x = Math.PI / 2;
      const blade = new THREE.Mesh(bladeGeo, bladeMat);
      blade.rotation.x = Math.PI / 2;
      blade.position.set(0, 0, -6.5);
      this.racketGroup.add(handle, blade);
    }
    this.rightArmPivot.add(this.racketGroup);
  }

  public setState(next: MascotState, durationSec?: number, returnTo: MascotState = 'ready'): void {
    this.state = next;
    this.stateTimer = durationSec ?? 0;
    this.autoReturnState = returnTo;
  }

  public triggerSwing(yawDeg: number): void {
    // Immediate state switch (< 50 ms host trigger requirement)
    const state: MascotState = yawDeg >= 0 ? 'forehand' : 'backhand';
    this.setState(state, 0.28, 'ready');
  }

  public setFaceTiltDeg(deg: number): void {
    this.faceTiltDeg = Math.max(-35, Math.min(35, deg));
  }

  public update(dt: number, worldX: number, worldZ: number): void {
    this.elapsed += dt;
    this.root.position.set(worldX, 0, worldZ);

    if (this.stateTimer > 0) {
      this.stateTimer -= dt;
      if (this.stateTimer <= 0) {
        this.state = this.autoReturnState;
      }
    }

    const target = STATE_POSES[this.state];
    const alpha = Math.min(1, dt / BLEND_DURATION_S);

    this.currentPose.bodyY += (target.bodyY - this.currentPose.bodyY) * alpha;
    this.currentPose.bodyPitch += (target.bodyPitch - this.currentPose.bodyPitch) * alpha;
    this.currentPose.bodyYaw += (target.bodyYaw - this.currentPose.bodyYaw) * alpha;
    this.currentPose.leftArmX += (target.leftArmX - this.currentPose.leftArmX) * alpha;
    this.currentPose.leftArmZ += (target.leftArmZ - this.currentPose.leftArmZ) * alpha;
    this.currentPose.rightArmX += (target.rightArmX - this.currentPose.rightArmX) * alpha;
    this.currentPose.rightArmY += (target.rightArmY - this.currentPose.rightArmY) * alpha;
    this.currentPose.rightArmZ += (target.rightArmZ - this.currentPose.rightArmZ) * alpha;

    const bob =
      this.state === 'celebrate'
        ? Math.abs(Math.sin(this.elapsed * 11)) * 12
        : Math.sin(this.elapsed * 3.5) * 1.2;

    this.bodyPivot.position.y = 22 + this.currentPose.bodyY + bob;
    this.bodyPivot.rotation.x = this.currentPose.bodyPitch;
    this.bodyPivot.rotation.y = this.currentPose.bodyYaw;

    this.leftArmPivot.rotation.set(this.currentPose.leftArmX, 0, this.currentPose.leftArmZ);
    this.rightArmPivot.rotation.set(
      this.currentPose.rightArmX,
      this.currentPose.rightArmY,
      this.currentPose.rightArmZ
    );

    // Phone tilt drives racket face pitch: tilting forward opens face, tilting back closes it
    this.racketGroup.rotation.x = (this.faceTiltDeg * Math.PI) / 180;
  }

  public dispose(): void {
    this.nameTex.dispose();
    (this.nameSprite.material as THREE.Material).dispose();
    this.geometries.forEach((g) => g.dispose());
    this.materials.forEach((m) => m.dispose());
  }
}
