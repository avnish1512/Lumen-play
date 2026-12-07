import React, { useEffect, useRef } from 'react';
import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { FIXED_DT } from '../../shared/constants.js';
import type { LumenGame } from '../../shared/gameInterface.js';
import type { Difficulty, GameId, Room, Score } from '../../shared/types.js';
import { useWakeLockEffect } from '../shared/wakeLock.js';
import { Arena } from './arena/Arena.js';
import { ArenaCamera } from './arena/Camera.js';
import { Crowd } from './arena/Crowd.js';
import { ArenaHud, type HudPlayerInfo } from './arena/Hud.js';
import { PlayerRig } from './arena/PlayerRig.js';

interface GameCanvasProps {
  game: LumenGame;
  gameId: GameId;
  room: Room;
  score: Score | null;
  paused?: boolean;
  allowLocalInput?: boolean;
  bloomEnabled?: boolean;
  showScenery?: boolean;
  onTogglePause?: () => void;
}

function formatBotLabel(diff?: Difficulty): string {
  if (diff === 'easy') return 'Bot - Easy';
  if (diff === 'hard') return 'Bot - Hard';
  return 'Bot - Medium';
}

function getInitials(label: string): string {
  const clean = label.trim();
  if (!clean) return 'P';
  if (clean === 'YOU') return 'YOU';
  if (clean.startsWith('Bot')) return 'BOT';
  return clean.slice(0, 2).toUpperCase();
}

export const GameCanvas: React.FC<GameCanvasProps> = ({
  game,
  gameId,
  room,
  score,
  paused = false,
  allowLocalInput = true,
  bloomEnabled = true,
  showScenery = true,
  onTogglePause,
}) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const hudHostRef = useRef<HTMLDivElement | null>(null);
  const pausedRef = useRef(paused);
  pausedRef.current = paused;

  const scoreRef = useRef<Score | null>(score);
  scoreRef.current = score;

  const bloomRef = useRef(bloomEnabled);
  bloomRef.current = bloomEnabled;

  const arenaRef = useRef<Arena | null>(null);
  const cameraRigRef = useRef<ArenaCamera | null>(null);

  useEffect(() => {
    return useWakeLockEffect(true);
  }, []);

  useEffect(() => {
    arenaRef.current?.setSceneryVisible(showScenery);
  }, [showScenery]);

  useEffect(() => {
    cameraRigRef.current?.setMode(room.mode, gameId);
  }, [room.mode, gameId]);

  useEffect(() => {
    const container = containerRef.current;
    const hudHost = hudHostRef.current;
    if (!container || !hudHost) return;

    const width = container.clientWidth || window.innerWidth;
    const height = container.clientHeight || window.innerHeight;

    const scene = new THREE.Scene();
    scene.background = new THREE.Color('#060812');
    scene.fog = new THREE.FogExp2('#060812', gameId === 'bowling' ? 0.00028 : 0.00055);

    const cameraRig = new ArenaCamera(width / height, room.mode, gameId);
    cameraRigRef.current = cameraRig;

    const renderer = new THREE.WebGLRenderer({
      antialias: true,
      powerPreference: 'high-performance',
    });
    renderer.setSize(width, height);
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.75));
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.08;
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    container.innerHTML = '';
    container.appendChild(renderer.domElement);

    // Lighting: hemisphere + ONE directional light casting shadows on the playing table only
    const hemi = new THREE.HemisphereLight('#a8c4ff', '#161b33', 0.85);
    scene.add(hemi);

    const keyLight = new THREE.DirectionalLight('#ffffff', 1.35);
    keyLight.position.set(140, 340, 190);
    keyLight.castShadow = true;
    keyLight.shadow.mapSize.set(1024, 1024);
    keyLight.shadow.camera.near = 60;
    keyLight.shadow.camera.far = 900;
    const shadowBound = gameId === 'bowling' ? 280 : 185;
    keyLight.shadow.camera.left = -shadowBound;
    keyLight.shadow.camera.right = shadowBound;
    keyLight.shadow.camera.top = shadowBound;
    keyLight.shadow.camera.bottom = -shadowBound;
    keyLight.shadow.bias = -0.0008;
    scene.add(keyLight);

    // Shared 3D Arena + InstancedMesh Crowd (1 draw call)
    const arena = new Arena({ gameId, showScenery });
    arenaRef.current = arena;
    scene.add(arena.group);

    const crowd = new Crowd(arena.standTiers, 720);
    scene.add(crowd.mesh);

    // Mascot PlayerRigs
    const rigs = new Map<number, PlayerRig>();
    const rigColors = [0x00f0ff, 0xff2bd6, 0x7b61ff, 0x22f59e];

    const resolveLabelForSeat = (seat: number): string => {
      if (room.mode === 'solo') {
        if (seat === 0) return 'YOU';
        return formatBotLabel(room.difficulty);
      }
      if (room.mode === 'online' && seat === 0) {
        return 'YOU';
      }
      const found = room.players.find((p) => p.seat === seat);
      return found?.name || `Player ${seat + 1}`;
    };

    const ensureRig = (seat: number, side: 'near' | 'far'): PlayerRig => {
      let rig = rigs.get(seat);
      if (!rig) {
        rig = new PlayerRig({
          label: resolveLabelForSeat(seat),
          side,
          gameId,
          accentColor: rigColors[seat % rigColors.length],
        });
        rigs.set(seat, rig);
        scene.add(rig.root);
      }
      return rig;
    };

    // Pre-create initial visual snapshot rigs
    const initSnap = game.getVisualSnapshot?.();
    if (initSnap) {
      initSnap.players.forEach((p) => ensureRig(p.seat, p.side));
    }

    // Optional Bloom composer
    const composer = new EffectComposer(renderer);
    composer.addPass(new RenderPass(scene, cameraRig.camera));
    const bloomPass = new UnrealBloomPass(
      new THREE.Vector2(width, height),
      0.55,
      0.5,
      0.38
    );
    composer.addPass(bloomPass);

    // DOM HUD
    hudHost.innerHTML = '';
    const hud = new ArenaHud({
      container: hudHost,
      onTogglePause: () => onTogglePause?.(),
    });

    const leftInfo: HudPlayerInfo = {
      name: resolveLabelForSeat(0),
      color: '#00f0ff',
      initials: getInitials(resolveLabelForSeat(0)),
    };
    const rightInfo: HudPlayerInfo = {
      name: resolveLabelForSeat(1),
      color: '#ff2bd6',
      initials: getInitials(resolveLabelForSeat(1)),
    };

    // Initial game render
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
        game.onLocalAction?.(
          gameId === 'bowling' ? 'throw' : gameId === 'air-hockey' ? 'strike' : 'forehand'
        );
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
      cameraRig.setAspect(w / h);
      renderer.setSize(w, h);
      composer.setSize(w, h);
    };
    window.addEventListener('resize', onResize);

    // Fixed 60 Hz physics loop + visual rig/crowd updates
    let rafId = 0;
    let lastTime = performance.now();
    let accumulator = 0;
    let lastObservedScoreSeq = initSnap?.lastScoreSeq ?? 0;
    const prevSwingTimes = new Map<number, number>();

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

      // Sync Crowd + PlayerRigs + Camera
      crowd.update(frameSec);
      cameraRig.update(frameSec);

      const snap = game.getVisualSnapshot?.();
      if (snap) {
        if (snap.lastScoreSeq !== lastObservedScoreSeq && snap.lastScorer) {
          lastObservedScoreSeq = snap.lastScoreSeq;
          crowd.react(snap.lastScorer);
          for (const p of snap.players) {
            const rig = ensureRig(p.seat, p.side);
            rig.setState(p.side === snap.lastScorer ? 'celebrate' : 'slump', 1.0, 'ready');
          }
        }

        for (const p of snap.players) {
          const rig = ensureRig(p.seat, p.side);
          rig.setFaceTiltDeg(p.faceTiltDeg);

          const prevSwing = prevSwingTimes.get(p.seat) ?? 0;
          if (p.lastSwingTime > prevSwing) {
            prevSwingTimes.set(p.seat, p.lastSwingTime);
            rig.triggerSwing(p.lastSwingYaw);
          } else if (p.isWaiting) {
            // Keep idle when waiting unless celebrating/slumping
          }

          rig.update(frameSec, p.x, p.z);
        }
      }

      const activeScore = scoreRef.current ?? game.getScore();
      hud.update({
        leftPlayer: leftInfo,
        rightPlayer: rightInfo,
        score: activeScore,
        paused: pausedRef.current,
        rallyState: snap?.rallyState ?? activeScore.statusText ?? 'In Play',
      });

      game.render(scene);

      if (bloomRef.current) {
        composer.render();
      } else {
        renderer.render(scene, cameraRig.camera);
      }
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
      hud.dispose();
      rigs.forEach((rig) => {
        scene.remove(rig.root);
        rig.dispose();
      });
      scene.remove(crowd.mesh);
      crowd.dispose();
      scene.remove(arena.group);
      arena.dispose();
      arenaRef.current = null;
      cameraRigRef.current = null;
      game.dispose?.(scene);
      composer.dispose();
      renderer.dispose();
    };
  }, [game, gameId, room.mode, room.difficulty, room.players, allowLocalInput]);

  return (
    <div style={{ position: 'absolute', inset: 0 }}>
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
      <div ref={hudHostRef} />
    </div>
  );
};
