import * as THREE from 'three';
import type { GameId, Mode } from '../../../shared/types.js';

interface CameraPose {
  pos: THREE.Vector3;
  look: THREE.Vector3;
}

function getTargetPose(mode: Mode, gameId: GameId): CameraPose {
  if (gameId === 'bowling') {
    if (mode === 'couch') {
      return {
        pos: new THREE.Vector3(240, 260, 220),
        look: new THREE.Vector3(0, 25, -900),
      };
    }
    return {
      pos: new THREE.Vector3(0, 148, 315),
      look: new THREE.Vector3(0, 28, -950),
    };
  }

  if (gameId === 'air-hockey') {
    if (mode === 'couch') {
      return {
        pos: new THREE.Vector3(0, 325, 115),
        look: new THREE.Vector3(0, 0, -5),
      };
    }
    return {
      pos: new THREE.Vector3(0, 205, 210),
      look: new THREE.Vector3(0, 10, -10),
    };
  }

  // Table Tennis
  if (mode === 'couch') {
    // Elevated centre camera so both near and far players are clearly visible
    return {
      pos: new THREE.Vector3(0, 295, 225),
      look: new THREE.Vector3(0, 68, 0),
    };
  }

  // Solo and Online: broadcast camera behind the near player's baseline
  return {
    pos: new THREE.Vector3(0, 178, 285),
    look: new THREE.Vector3(0, 82, -20),
  };
}

export class ArenaCamera {
  public readonly camera: THREE.PerspectiveCamera;
  private currentPos = new THREE.Vector3();
  private currentLook = new THREE.Vector3();
  private targetPos = new THREE.Vector3();
  private targetLook = new THREE.Vector3();

  constructor(aspect: number, mode: Mode, gameId: GameId) {
    this.camera = new THREE.PerspectiveCamera(50, aspect, 1, 5000);
    const initial = getTargetPose(mode, gameId);
    this.currentPos.copy(initial.pos);
    this.currentLook.copy(initial.look);
    this.targetPos.copy(initial.pos);
    this.targetLook.copy(initial.look);
    this.camera.position.copy(this.currentPos);
    this.camera.lookAt(this.currentLook);
  }

  public setMode(mode: Mode, gameId: GameId): void {
    const next = getTargetPose(mode, gameId);
    this.targetPos.copy(next.pos);
    this.targetLook.copy(next.look);
  }

  public setAspect(aspect: number): void {
    this.camera.aspect = aspect;
    this.camera.updateProjectionMatrix();
  }

  public update(dt: number): void {
    const alpha = Math.min(1, dt * 4.5);
    this.currentPos.lerp(this.targetPos, alpha);
    this.currentLook.lerp(this.targetLook, alpha);
    this.camera.position.copy(this.currentPos);
    this.camera.lookAt(this.currentLook);
  }
}
