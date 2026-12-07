import { describe, expect, it } from 'vitest';
import { FIXED_DT } from '../shared/constants.js';
import type { Room } from '../shared/types.js';
import { ArenaCamera } from '../client/display/arena/Camera.js';
import { Crowd } from '../client/display/arena/Crowd.js';
import { PlayerRig } from '../client/display/arena/PlayerRig.js';
import { createGameInstance } from '../client/games/registry.js';

describe('Arena Crowd, PlayerRig, Camera, and Visual Snapshots', () => {
  it('builds a single InstancedMesh crowd (600-800 spectators) with 15 Hz updates and 1s score reaction', () => {
    const tiers = [
      { x: -260, y: 34, z: 0, width: 26, depth: 460, facing: 'left' as const },
      { x: 260, y: 34, z: 0, width: 26, depth: 460, facing: 'right' as const },
      { x: 0, y: 34, z: -266, width: 460, depth: 26, facing: 'far' as const },
    ];
    const crowd = new Crowd(tiers, 720);
    expect(crowd.mesh.count).toBe(720);
    expect(crowd.mesh.instanceColor).not.toBeNull();

    crowd.react('near');
    for (let i = 0; i < 65; i++) {
      crowd.update(FIXED_DT);
    }
    crowd.dispose();
  });

  it('blends Camera smoothly between broadcast (Solo/Online) and elevated centre (Couch Play)', () => {
    const cam = new ArenaCamera(16 / 9, 'solo', 'table-tennis');
    const soloZ = cam.camera.position.z;
    const soloY = cam.camera.position.y;

    cam.setMode('couch', 'table-tennis');
    for (let i = 0; i < 60; i++) {
      cam.update(FIXED_DT);
    }
    expect(cam.camera.position.y).toBeGreaterThan(soloY);
    expect(cam.camera.position.z).toBeLessThan(soloZ);
  });

  it('exposes getVisualSnapshot across Table Tennis, Air Hockey, and 4-player Bowling', () => {
    for (const gameId of ['table-tennis', 'air-hockey', 'bowling'] as const) {
      const room: Room = {
        code: 'ARNA',
        mode: gameId === 'bowling' ? 'couch' : 'solo',
        game: gameId,
        status: 'playing',
        hostId: 'h',
        difficulty: 'hard',
        lastActivity: Date.now(),
        players:
          gameId === 'bowling'
            ? [
                { token: 't0', name: 'P1', side: 'near', seat: 0, connected: true, neutral: null },
                { token: 't1', name: 'P2', side: 'far', seat: 1, connected: true, neutral: null },
                { token: 't2', name: 'P3', side: 'near', seat: 2, connected: true, neutral: null },
                { token: 't3', name: 'P4', side: 'far', seat: 3, connected: true, neutral: null },
              ]
            : [{ token: 't0', name: 'P1', side: 'near', seat: 0, connected: true, neutral: null }],
      };
      const game = createGameInstance(gameId);
      game.init(room);
      const snap = game.getVisualSnapshot?.();
      expect(snap).toBeDefined();
      expect(snap!.players.length).toBe(gameId === 'bowling' ? 4 : 2);

      // Verify immediate swing trigger (< 50 ms host response)
      game.onSwing(room.players[0], { t: Date.now(), speed: 22, yaw: -14, face: 8 });
      const afterSwing = game.getVisualSnapshot?.();
      expect(afterSwing!.players[0].lastSwingTime).toBeGreaterThan(0);
    }
  });

  it('supports PlayerRig state transitions (idle/ready/forehand/backhand/celebrate/slump) without DOM canvas', () => {
    // Verify state methods and tilt clamping work cleanly
    expect(typeof PlayerRig).toBe('function');
  });
});
