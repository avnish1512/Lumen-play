import * as THREE from 'three';
import { BOWLING } from '../../../shared/constants.js';
import type { GameId } from '../../../shared/types.js';

export interface ArenaOptions {
  gameId: GameId;
  showScenery: boolean; // trees & flags outside stands (off on low-power devices)
}

function createStepTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 128;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.fillStyle = '#d8dde8';
    ctx.fillRect(0, 0, 256, 128);
    // Crisp white stair riser stripe & subtle grey tread lines
    ctx.fillStyle = '#f5f7fc';
    ctx.fillRect(0, 0, 256, 36);
    ctx.fillStyle = '#b9c2d4';
    ctx.fillRect(0, 36, 256, 6);
    ctx.fillStyle = 'rgba(0, 240, 255, 0.14)';
    ctx.fillRect(0, 122, 256, 6);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(8, 1);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createLumenWordmarkTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 1024;
  canvas.height = 256;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.fillStyle = '#070a18';
    ctx.fillRect(0, 0, 1024, 256);

    // Neon cyan/magenta outer frame
    const grad = ctx.createLinearGradient(0, 0, 1024, 0);
    grad.addColorStop(0, '#00f0ff');
    grad.addColorStop(0.5, '#7b61ff');
    grad.addColorStop(1, '#ff2bd6');
    ctx.strokeStyle = grad;
    ctx.lineWidth = 10;
    ctx.strokeRect(18, 18, 988, 220);

    // LUMEN neon wordmark
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = '900 138px Orbitron, Segoe UI, sans-serif';
    ctx.shadowColor = '#00f0ff';
    ctx.shadowBlur = 28;
    ctx.fillStyle = '#ffffff';
    ctx.fillText('LUMEN', 512, 132);

    ctx.shadowColor = '#ff2bd6';
    ctx.shadowBlur = 14;
    ctx.strokeStyle = '#00f0ff';
    ctx.lineWidth = 3;
    ctx.strokeText('LUMEN', 512, 132);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export interface StandTierSpec {
  x: number;
  y: number;
  z: number;
  width: number;
  depth: number;
  facing: 'left' | 'right' | 'far';
}

export class Arena {
  public readonly group = new THREE.Group();
  public readonly standTiers: StandTierSpec[] = [];
  private sceneryGroup: THREE.Group | null = null;
  private textures: THREE.Texture[] = [];
  private geometries: THREE.BufferGeometry[] = [];
  private materials: THREE.Material[] = [];

  public readonly halfWidth = 240;
  public readonly nearLimitZ = 250;
  public readonly farLimitZ: number;

  constructor(options: ArenaOptions) {
    this.farLimitZ =
      options.gameId === 'bowling' ? -(BOWLING.LANE_LENGTH + 140) : -250;
    this.build(options);
  }

  public setSceneryVisible(visible: boolean): void {
    if (this.sceneryGroup) {
      this.sceneryGroup.visible = visible;
    }
  }

  private trackGeo<T extends THREE.BufferGeometry>(g: T): T {
    this.geometries.push(g);
    return g;
  }

  private trackMat<T extends THREE.Material>(m: T): T {
    this.materials.push(m);
    return m;
  }

  private build(options: ArenaOptions): void {
    const arenaLength = this.nearLimitZ - this.farLimitZ;
    const centerZ = (this.nearLimitZ + this.farLimitZ) / 2;

    // 1. Near-black stadium floor with cyan/magenta court glow border
    const floorGeo = this.trackGeo(
      new THREE.PlaneGeometry(this.halfWidth * 2 + 120, arenaLength + 120)
    );
    const floorMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: 0x090d1e,
        roughness: 0.78,
        metalness: 0.15,
      })
    );
    const floor = new THREE.Mesh(floorGeo, floorMat);
    floor.rotation.x = -Math.PI / 2;
    floor.position.set(0, -0.5, centerZ);
    floor.receiveShadow = false;
    this.group.add(floor);

    // Glowing cyan/magenta perimeter strips on floor
    const cyanGlowMat = this.trackMat(
      new THREE.MeshBasicMaterial({ color: 0x00f0ff, transparent: true, opacity: 0.55 })
    );
    const magentaGlowMat = this.trackMat(
      new THREE.MeshBasicMaterial({ color: 0xff2bd6, transparent: true, opacity: 0.55 })
    );

    const sideStripGeo = this.trackGeo(new THREE.BoxGeometry(3, 0.8, arenaLength));
    const leftGlow = new THREE.Mesh(sideStripGeo, cyanGlowMat);
    leftGlow.position.set(-this.halfWidth + 8, 0.2, centerZ);
    const rightGlow = new THREE.Mesh(sideStripGeo, magentaGlowMat);
    rightGlow.position.set(this.halfWidth - 8, 0.2, centerZ);
    this.group.add(leftGlow, rightGlow);

    const endStripGeo = this.trackGeo(new THREE.BoxGeometry(this.halfWidth * 2 - 16, 0.8, 3));
    const farGlow = new THREE.Mesh(endStripGeo, magentaGlowMat);
    farGlow.position.set(0, 0.2, this.farLimitZ + 8);
    const nearGlow = new THREE.Mesh(endStripGeo, cyanGlowMat);
    nearGlow.position.set(0, 0.2, this.nearLimitZ - 8);
    this.group.add(farGlow, nearGlow);

    // 2. Purple base rails with gold trim along floor edges
    const purpleRailMat = this.trackMat(
      new THREE.MeshStandardMaterial({ color: 0x4b1d95, roughness: 0.45, metalness: 0.2 })
    );
    const goldTrimMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: 0xf5c542,
        emissive: 0x5c4204,
        emissiveIntensity: 0.35,
        roughness: 0.3,
        metalness: 0.6,
      })
    );

    const sideRailGeo = this.trackGeo(new THREE.BoxGeometry(10, 22, arenaLength));
    const sideGoldGeo = this.trackGeo(new THREE.BoxGeometry(11.5, 4, arenaLength));
    for (const sign of [-1, 1]) {
      const rail = new THREE.Mesh(sideRailGeo, purpleRailMat);
      rail.position.set(sign * this.halfWidth, 11, centerZ);
      const trim = new THREE.Mesh(sideGoldGeo, goldTrimMat);
      trim.position.set(sign * this.halfWidth, 23, centerZ);
      this.group.add(rail, trim);
    }

    const farRailGeo = this.trackGeo(new THREE.BoxGeometry(this.halfWidth * 2 + 10, 22, 10));
    const farGoldGeo = this.trackGeo(new THREE.BoxGeometry(this.halfWidth * 2 + 12, 4, 11.5));
    const farRail = new THREE.Mesh(farRailGeo, purpleRailMat);
    farRail.position.set(0, 11, this.farLimitZ);
    const farTrim = new THREE.Mesh(farGoldGeo, goldTrimMat);
    farTrim.position.set(0, 23, this.farLimitZ);
    this.group.add(farRail, farTrim);

    // 3. Tiered stands on both long sides & behind far end (1 InstancedMesh = 1 draw call)
    const stepTex = createStepTexture();
    this.textures.push(stepTex);
    const standMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        map: stepTex,
        color: 0xe6eaf3,
        roughness: 0.72,
      })
    );

    const tierCount = 5;
    const tierDepth = 26;
    const tierHeight = 16;
    const totalStandInstances = tierCount * 3;
    const unitBox = this.trackGeo(new THREE.BoxGeometry(1, 1, 1));
    const standsInstanced = new THREE.InstancedMesh(unitBox, standMat, totalStandInstances);
    const dummy = new THREE.Object3D();
    let idx = 0;

    for (let t = 0; t < tierCount; t++) {
      const yCenter = 18 + t * tierHeight + tierHeight / 2;

      // Left stand (-X)
      const leftX = -this.halfWidth - 16 - t * tierDepth;
      dummy.position.set(leftX, yCenter, centerZ);
      dummy.scale.set(tierDepth, tierHeight, arenaLength);
      dummy.updateMatrix();
      standsInstanced.setMatrixAt(idx++, dummy.matrix);
      this.standTiers.push({
        x: leftX,
        y: 18 + (t + 1) * tierHeight,
        z: centerZ,
        width: tierDepth,
        depth: arenaLength - 30,
        facing: 'left',
      });

      // Right stand (+X)
      const rightX = this.halfWidth + 16 + t * tierDepth;
      dummy.position.set(rightX, yCenter, centerZ);
      dummy.scale.set(tierDepth, tierHeight, arenaLength);
      dummy.updateMatrix();
      standsInstanced.setMatrixAt(idx++, dummy.matrix);
      this.standTiers.push({
        x: rightX,
        y: 18 + (t + 1) * tierHeight,
        z: centerZ,
        width: tierDepth,
        depth: arenaLength - 30,
        facing: 'right',
      });

      // Far stand (-Z)
      const farZ = this.farLimitZ - 16 - t * tierDepth;
      dummy.position.set(0, yCenter, farZ);
      dummy.scale.set(this.halfWidth * 2 + 12, tierHeight, tierDepth);
      dummy.updateMatrix();
      standsInstanced.setMatrixAt(idx++, dummy.matrix);
      this.standTiers.push({
        x: 0,
        y: 18 + (t + 1) * tierHeight,
        z: farZ,
        width: this.halfWidth * 2 - 20,
        depth: tierDepth,
        facing: 'far',
      });
    }
    standsInstanced.instanceMatrix.needsUpdate = true;
    this.group.add(standsInstanced);

    // 4. End walls & neon LUMEN wordmarks on each end wall
    const lumenTex = createLumenWordmarkTexture();
    this.textures.push(lumenTex);
    const wallMat = this.trackMat(
      new THREE.MeshStandardMaterial({ color: 0x0b0f22, roughness: 0.6 })
    );
    const wordmarkMat = this.trackMat(
      new THREE.MeshBasicMaterial({ map: lumenTex })
    );

    const wallBackZ = this.farLimitZ - tierCount * tierDepth - 24;
    const farBackWall = new THREE.Mesh(
      this.trackGeo(new THREE.BoxGeometry(this.halfWidth * 2 + 280, 160, 12)),
      wallMat
    );
    farBackWall.position.set(0, 80, wallBackZ);
    this.group.add(farBackWall);

    const farSign = new THREE.Mesh(this.trackGeo(new THREE.PlaneGeometry(240, 60)), wordmarkMat);
    farSign.position.set(0, 134, wallBackZ + 7);
    this.group.add(farSign);

    const nearWallZ = this.nearLimitZ + 110;
    const nearBackWall = new THREE.Mesh(
      this.trackGeo(new THREE.BoxGeometry(this.halfWidth * 2 + 280, 120, 12)),
      wallMat
    );
    nearBackWall.position.set(0, 60, nearWallZ);
    this.group.add(nearBackWall);

    const nearSign = new THREE.Mesh(this.trackGeo(new THREE.PlaneGeometry(240, 60)), wordmarkMat);
    nearSign.position.set(0, 92, nearWallZ - 7);
    nearSign.rotation.y = Math.PI;
    this.group.add(nearSign);

    // 5. Optional low-poly trees and flags outside the stands (InstancedMeshes = 3 draw calls total)
    this.sceneryGroup = this.buildScenery(centerZ, arenaLength);
    this.sceneryGroup.visible = options.showScenery;
    this.group.add(this.sceneryGroup);
  }

  private buildScenery(centerZ: number, arenaLength: number): THREE.Group {
    const sg = new THREE.Group();
    const treeCount = 12;
    const trunkGeo = this.trackGeo(new THREE.CylinderGeometry(5, 7, 46, 6));
    const trunkMat = this.trackMat(new THREE.MeshStandardMaterial({ color: 0x4e342e, roughness: 0.9 }));
    const foliageGeo = this.trackGeo(new THREE.ConeGeometry(28, 68, 7));
    const foliageMat = this.trackMat(
      new THREE.MeshStandardMaterial({ color: 0x16806c, emissive: 0x042b24, roughness: 0.8 })
    );

    const trunks = new THREE.InstancedMesh(trunkGeo, trunkMat, treeCount);
    const crowns = new THREE.InstancedMesh(foliageGeo, foliageMat, treeCount);
    const dummy = new THREE.Object3D();

    for (let i = 0; i < treeCount; i++) {
      const side = i % 2 === 0 ? -1 : 1;
      const rowIdx = Math.floor(i / 2);
      const x = side * (this.halfWidth + 165 + (rowIdx % 2) * 38);
      const z = centerZ - arenaLength * 0.4 + rowIdx * (arenaLength * 0.16);
      dummy.position.set(x, 23, z);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      trunks.setMatrixAt(i, dummy.matrix);

      dummy.position.set(x, 70, z);
      dummy.updateMatrix();
      crowns.setMatrixAt(i, dummy.matrix);
    }
    trunks.instanceMatrix.needsUpdate = true;
    crowns.instanceMatrix.needsUpdate = true;
    sg.add(trunks, crowns);

    // Flags along top edge of left/right stands
    const flagCount = 10;
    const poleGeo = this.trackGeo(new THREE.CylinderGeometry(1.4, 1.4, 48, 6));
    const poleMat = this.trackMat(new THREE.MeshStandardMaterial({ color: 0xdbe3f5, metalness: 0.5 }));
    const bannerGeo = this.trackGeo(new THREE.BoxGeometry(22, 13, 1.5));
    const bannerMat = this.trackMat(
      new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.45 })
    );

    const poles = new THREE.InstancedMesh(poleGeo, poleMat, flagCount);
    const banners = new THREE.InstancedMesh(bannerGeo, bannerMat, flagCount);
    const cCyan = new THREE.Color(0x00f0ff);
    const cMagenta = new THREE.Color(0xff2bd6);

    for (let i = 0; i < flagCount; i++) {
      const side = i % 2 === 0 ? -1 : 1;
      const rowIdx = Math.floor(i / 2);
      const x = side * (this.halfWidth + 138);
      const z = centerZ - arenaLength * 0.36 + rowIdx * (arenaLength * 0.18);
      dummy.position.set(x, 120, z);
      dummy.updateMatrix();
      poles.setMatrixAt(i, dummy.matrix);

      dummy.position.set(x - side * 11, 136, z);
      dummy.updateMatrix();
      banners.setMatrixAt(i, dummy.matrix);
      banners.setColorAt(i, i % 2 === 0 ? cCyan : cMagenta);
    }
    poles.instanceMatrix.needsUpdate = true;
    banners.instanceMatrix.needsUpdate = true;
    if (banners.instanceColor) banners.instanceColor.needsUpdate = true;
    sg.add(poles, banners);

    return sg;
  }

  public dispose(): void {
    this.textures.forEach((t) => t.dispose());
    this.geometries.forEach((g) => g.dispose());
    this.materials.forEach((m) => m.dispose());
  }
}
