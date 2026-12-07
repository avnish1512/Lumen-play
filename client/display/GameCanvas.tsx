import React, { useEffect, useRef } from 'react';
import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { FIXED_DT } from '../../shared/constants.js';
import type { LumenGame } from '../../shared/gameInterface.js';
import type { GameId } from '../../shared/types.js';
import { useWakeLockEffect } from '../shared/wakeLock.js';

interface GameCanvasProps {
  game: LumenGame;
  gameId: GameId;
  paused?: boolean;
  allowLocalInput?: boolean;
}

export const GameCanvas: React.FC<GameCanvasProps> = ({
  game,
  gameId,
  paused = false,
  allowLocalInput = true,
}) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const pausedRef = useRef(paused);
  pausedRef.current = paused;

  useEffect(() => {
    return useWakeLockEffect(true);
  }, []);

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    const width = container.clientWidth || window.innerWidth;
    const height = container.clientHeight || window.innerHeight;

    const scene = new THREE.Scene();
    scene.background = new THREE.Color('#050711');
    scene.fog = new THREE.FogExp2('#050711', 0.00055);

    const camera = new THREE.PerspectiveCamera(50, width / height, 1, 5000);
    configureCameraForGame(camera, gameId);

    const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
    renderer.setSize(width, height);
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.1;
    container.innerHTML = '';
    container.appendChild(renderer.domElement);

    // Lighting
    const ambient = new THREE.AmbientLight('#8aa8ff', 0.65);
    scene.add(ambient);

    const keyLight = new THREE.DirectionalLight('#ffffff', 1.25);
    keyLight.position.set(120, 320, 180);
    scene.add(keyLight);

    const cyanRim = new THREE.PointLight('#00f0ff', 2.2, 900, 1.2);
    cyanRim.position.set(-160, 190, 220);
    scene.add(cyanRim);

    const magentaRim = new THREE.PointLight('#ff2bd6', 2.2, 900, 1.2);
    magentaRim.position.set(160, 190, -220);
    scene.add(magentaRim);

    // Subtle neon floor grid
    const grid = new THREE.GridHelper(1800, 36, 0x00f0ff, 0x162044);
    grid.position.y = gameId === 'bowling' ? -2 : 0;
    const gridMat = grid.material as THREE.Material | THREE.Material[];
    if (Array.isArray(gridMat)) {
      gridMat.forEach((m) => {
        m.transparent = true;
        m.opacity = 0.25;
      });
    } else {
      gridMat.transparent = true;
      gridMat.opacity = 0.25;
    }
    scene.add(grid);

    // Bloom post-processing
    const composer = new EffectComposer(renderer);
    composer.addPass(new RenderPass(scene, camera));
    const bloomPass = new UnrealBloomPass(
      new THREE.Vector2(width, height),
      0.65,
      0.55,
      0.32
    );
    composer.addPass(bloomPass);

    // Initial scene render hook
    game.render(scene);

    // Local keyboard & pointer controls
    const keys = new Set<string>();
    let pointerNx = 0;
    let pointerNy = 0;
    let pointerDown = false;

    const onKeyDown = (e: KeyboardEvent) => {
      if (!allowLocalInput) return;
      keys.add(e.code);
      if (e.code === 'Space') {
        e.preventDefault();
        game.onLocalAction?.(gameId === 'bowling' ? 'throw' : gameId === 'air-hockey' ? 'strike' : 'forehand');
      } else if (e.code === 'KeyF' || e.code === 'KeyJ') {
        game.onLocalAction?.('forehand');
      } else if (e.code === 'KeyB' || e.code === 'KeyK') {
        game.onLocalAction?.('backhand');
      } else if (e.code === 'KeyL') {
        game.onLocalAction?.('lob');
      }
    };

    const onKeyUp = (e: KeyboardEvent) => {
      keys.delete(e.code);
    };

    const onPointerMove = (e: PointerEvent) => {
      if (!allowLocalInput) return;
      const rect = renderer.domElement.getBoundingClientRect();
      pointerNx = ((e.clientX - rect.left) / rect.width) * 2 - 1;
      pointerNy = ((e.clientY - rect.top) / rect.height) * 2 - 1;
      game.onLocalPointer?.(pointerNx, pointerNy, pointerDown);
    };

    const onPointerDown = (e: PointerEvent) => {
      if (!allowLocalInput) return;
      pointerDown = true;
      onPointerMove(e);
      game.onLocalAction?.(
        gameId === 'bowling' ? 'throw' : gameId === 'air-hockey' ? 'strike' : 'forehand'
      );
    };

    const onPointerUp = () => {
      pointerDown = false;
    };

    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    renderer.domElement.addEventListener('pointermove', onPointerMove);
    renderer.domElement.addEventListener('pointerdown', onPointerDown);
    window.addEventListener('pointerup', onPointerUp);

    const onResize = () => {
      const w = container.clientWidth || window.innerWidth;
      const h = container.clientHeight || window.innerHeight;
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
      composer.setSize(w, h);
    };
    window.addEventListener('resize', onResize);

    // Fixed 60 Hz physics accumulator loop outside React
    let rafId = 0;
    let lastTime = performance.now();
    let accumulator = 0;

    const tick = (now: number) => {
      rafId = requestAnimationFrame(tick);
      const frameSec = Math.min(0.1, (now - lastTime) / 1000);
      lastTime = now;

      if (!pausedRef.current) {
        if (allowLocalInput) {
          let dx = 0;
          let dy = 0;
          if (keys.has('ArrowLeft') || keys.has('KeyA')) dx -= 1;
          if (keys.has('ArrowRight') || keys.has('KeyD')) dx += 1;
          if (keys.has('ArrowUp') || keys.has('KeyW')) dy -= 1;
          if (keys.has('ArrowDown') || keys.has('KeyS')) dy += 1;
          if (dx !== 0 || dy !== 0) {
            pointerNx = Math.max(-1, Math.min(1, pointerNx + dx * 0.035));
            pointerNy = Math.max(-1, Math.min(1, pointerNy + dy * 0.035));
            game.onLocalPointer?.(pointerNx, pointerNy, pointerDown);
          }
        }

        accumulator += frameSec;
        while (accumulator >= FIXED_DT) {
          game.update(FIXED_DT);
          accumulator -= FIXED_DT;
        }
      }

      game.render(scene);
      composer.render();
    };

    rafId = requestAnimationFrame(tick);

    return () => {
      cancelAnimationFrame(rafId);
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      renderer.domElement.removeEventListener('pointermove', onPointerMove);
      renderer.domElement.removeEventListener('pointerdown', onPointerDown);
      window.removeEventListener('pointerup', onPointerUp);
      window.removeEventListener('resize', onResize);
      game.dispose?.(scene);
      composer.dispose();
      renderer.dispose();
    };
  }, [game, gameId, allowLocalInput]);

  return (
    <div
      ref={containerRef}
      style={{
        width: '100%',
        height: '100%',
        position: 'absolute',
        inset: 0,
        cursor: allowLocalInput ? 'crosshair' : 'default',
      }}
    />
  );
};

function configureCameraForGame(camera: THREE.PerspectiveCamera, gameId: GameId): void {
  switch (gameId) {
    case 'table-tennis':
      camera.position.set(0, 178, 255);
      camera.lookAt(0, 82, -18);
      break;
    case 'air-hockey':
      camera.position.set(0, 225, 165);
      camera.lookAt(0, 0, 0);
      break;
    case 'bowling':
      camera.position.set(0, 145, 310);
      camera.lookAt(0, 28, -950);
      break;
  }
}
