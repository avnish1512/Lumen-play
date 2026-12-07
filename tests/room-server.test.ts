import { afterEach, describe, expect, it } from 'vitest';
import { io as clientIo, type Socket } from 'socket.io-client';
import { ROOM_IDLE_EXPIRY_MS } from '../shared/constants.js';
import { SOCKET_EVENTS } from '../shared/events.js';
import type { Room, RoomCreateAck, RoomJoinAck, Score } from '../shared/types.js';
import { createAppServer, type AppServerHandle } from '../server/index.js';
import { RoomManager, generateRoomCode } from '../server/roomManager.js';

describe('RoomManager unit tests', () => {
  it('generates 4-letter codes skipping 0, O, 1, I and handles 50 rooms cleanly', () => {
    const mgr = new RoomManager();
    const codes = new Set<string>();
    for (let i = 0; i < 50; i++) {
      const ack = mgr.createRoom(`host-${i}`, { mode: 'couch', game: 'table-tennis' });
      expect(ack.ok).toBe(true);
      expect(ack.code).toHaveLength(4);
      expect(ack.code).not.toMatch(/[0O1I]/);
      codes.add(ack.code!);
    }
    expect(codes.size).toBe(50);
    expect(mgr.getRoomCount()).toBe(50);

    // Explicitly verify generator avoids ambiguous characters across 200 samples
    const seen = new Set<string>();
    for (let i = 0; i < 200; i++) {
      const c = generateRoomCode(seen);
      expect(c).not.toMatch(/[0O1I]/);
      seen.add(c);
    }
    mgr.destroyAll();
  });

  it('allows rejoin with token within 30s and prunes idle rooms after 10m', () => {
    const mgr = new RoomManager();
    const now = 1_000_000;
    const created = mgr.createRoom('host-1', { mode: 'couch', game: 'table-tennis' }, now);
    const code = created.code!;

    const joined = mgr.joinRoom('p1-sock-1', { code, name: 'Alice' }, now + 1000);
    expect(joined.ok).toBe(true);
    const token = joined.token!;

    // Simulate screen lock disconnect
    mgr.handleDisconnect('p1-sock-1', 30_000);
    expect(mgr.getRoom(code)?.players[0].connected).toBe(false);

    // Rejoin with same token
    const rejoined = mgr.joinRoom('p1-sock-2', { code, token, name: 'Alice' }, now + 5000);
    expect(rejoined.ok).toBe(true);
    expect(rejoined.seat).toBe(0);
    expect(mgr.getRoom(code)?.players[0].connected).toBe(true);

    // Idle prune after 10 minutes
    const pruned = mgr.pruneIdleRooms(now + ROOM_IDLE_EXPIRY_MS + 10_000);
    expect(pruned).toContain(code);
    expect(mgr.getRoomCount()).toBe(0);
  });
});

describe('Socket.IO room & relay integration', () => {
  let handle: AppServerHandle | null = null;
  const clients: Socket[] = [];

  afterEach(async () => {
    for (const c of clients) {
      c.disconnect();
    }
    clients.length = 0;
    if (handle) {
      await handle.close();
      handle = null;
    }
  });

  it('creates room, joins 2 players, relays motion/swing/score, and supports rematch', async () => {
    handle = createAppServer({ serveStatic: false });
    await new Promise<void>((resolve) => {
      handle!.httpServer.listen(0, '127.0.0.1', () => resolve());
    });
    const addr = handle.httpServer.address();
    const port = typeof addr === 'object' && addr ? addr.port : 0;
    const url = `http://127.0.0.1:${port}`;

    const connectClient = () =>
      new Promise<Socket>((resolve) => {
        const s = clientIo(url, { transports: ['websocket'], forceNew: true });
        clients.push(s);
        s.on('connect', () => resolve(s));
      });

    const host = await connectClient();
    const p1 = await connectClient();
    const p2 = await connectClient();

    const created = await new Promise<RoomCreateAck>((resolve) => {
      host.emit(SOCKET_EVENTS.ROOM_CREATE, { mode: 'couch', game: 'table-tennis' }, resolve);
    });
    expect(created.ok).toBe(true);
    const code = created.code!;

    const j1 = await new Promise<RoomJoinAck>((resolve) => {
      p1.emit(SOCKET_EVENTS.ROOM_JOIN, { code, name: 'P1' }, resolve);
    });
    const j2 = await new Promise<RoomJoinAck>((resolve) => {
      p2.emit(SOCKET_EVENTS.ROOM_JOIN, { code, name: 'P2' }, resolve);
    });
    expect(j1.ok).toBe(true);
    expect(j1.seat).toBe(0);
    expect(j2.ok).toBe(true);
    expect(j2.seat).toBe(1);

    const swingPromise = new Promise<{ seat: number; swing: { speed: number } }>((resolve) => {
      host.on(SOCKET_EVENTS.CTRL_SWING, resolve);
    });

    p1.emit(SOCKET_EVENTS.CTRL_SWING, { t: Date.now(), speed: 24, yaw: 5, face: 10 });
    const relayedSwing = await swingPromise;
    expect(relayedSwing.seat).toBe(0);
    expect(relayedSwing.swing.speed).toBe(24);

    const scorePromise = new Promise<Score>((resolve) => {
      p1.on(SOCKET_EVENTS.MATCH_SCORE, resolve);
    });
    host.emit(SOCKET_EVENTS.MATCH_SCORE, { points: [11, 8], winner: 0 });
    const gotScore = await scorePromise;
    expect(gotScore.points).toEqual([11, 8]);
    expect(gotScore.winner).toBe(0);

    const rematchStatePromise = new Promise<Room>((resolve) => {
      p1.on(SOCKET_EVENTS.ROOM_STATE, (r: Room) => {
        if (r.status === 'playing') resolve(r);
      });
    });
    host.emit(SOCKET_EVENTS.MATCH_REMATCH);
    const rematchRoom = await rematchStatePromise;
    expect(rematchRoom.status).toBe('playing');
  });

  it('handles 100 simultaneous connected phone clients across rooms', async () => {
    handle = createAppServer({ serveStatic: false });
    await new Promise<void>((resolve) => {
      handle!.httpServer.listen(0, '127.0.0.1', () => resolve());
    });
    const addr = handle.httpServer.address();
    const port = typeof addr === 'object' && addr ? addr.port : 0;
    const url = `http://127.0.0.1:${port}`;

    // Create 25 rooms across hosts with 4 bowling players each = 100 phones
    const roomCodes: string[] = [];
    for (let r = 0; r < 25; r++) {
      const host = clientIo(url, { transports: ['websocket'], forceNew: true });
      clients.push(host);
      await new Promise<void>((resolve) => host.on('connect', () => resolve()));
      const ack = await new Promise<RoomCreateAck>((resolve) => {
        host.emit(SOCKET_EVENTS.ROOM_CREATE, { mode: 'couch', game: 'bowling' }, resolve);
      });
      expect(ack.ok).toBe(true);
      roomCodes.push(ack.code!);
    }

    const joins = Array.from({ length: 100 }, (_, i) => {
      return new Promise<RoomJoinAck>((resolve) => {
        const s = clientIo(url, { transports: ['websocket'], forceNew: true });
        clients.push(s);
        s.on('connect', () => {
          const code = roomCodes[Math.floor(i / 4)];
          s.emit(SOCKET_EVENTS.ROOM_JOIN, { code, name: `Phone-${i}` }, resolve);
        });
      });
    });

    const results = await Promise.all(joins);
    expect(results.every((r) => r.ok)).toBe(true);
    expect(handle.roomManager.getRoomCount()).toBe(25);
  });
});
