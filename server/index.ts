import express from 'express';
import http from 'node:http';
import path from 'node:path';
import fs from 'node:fs';
import { Server } from 'socket.io';
import { SOCKET_EVENTS } from '../shared/events.js';
import { RoomManager } from './roomManager.js';
import { attachSocketHandlers } from './socketHandler.js';

export interface AppServerHandle {
  app: express.Express;
  httpServer: http.Server;
  io: Server;
  roomManager: RoomManager;
  close: () => Promise<void>;
}

export function createAppServer(options?: { serveStatic?: boolean }): AppServerHandle {
  const app = express();
  const httpServer = http.createServer(app);
  const rawOrigins = process.env.CORS_ORIGIN?.trim();
  const corsOrigin =
    !rawOrigins || rawOrigins === '*'
      ? '*'
      : rawOrigins.split(',').map((o) => o.trim()).filter(Boolean);

  const io = new Server(httpServer, {
    cors: {
      origin: corsOrigin,
      methods: ['GET', 'POST'],
    },
    pingInterval: 10000,
    pingTimeout: 10000,
  });

  const roomManager = new RoomManager({
    onRoomChanged: (room) => {
      io.to(room.code).emit(SOCKET_EVENTS.ROOM_STATE, room);
    },
    onRoomClosed: (code, reason) => {
      io.to(code).emit('room:closed', { code, reason });
    },
  });

  attachSocketHandlers(io, roomManager);

  const pruneInterval = setInterval(() => {
    roomManager.pruneIdleRooms();
  }, 60_000);

  app.get('/api/health', (_req, res) => {
    res.json({
      ok: true,
      rooms: roomManager.getRoomCount(),
      uptimeSec: Math.round(process.uptime()),
    });
  });

  const distDir = path.resolve(process.cwd(), 'dist');
  if (options?.serveStatic !== false && fs.existsSync(distDir)) {
    app.use(express.static(distDir));
    app.get('/{*splat}', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  } else {
    app.get('/', (_req, res) => {
      res.json({
        name: 'lumen-play-server',
        ok: true,
        rooms: roomManager.getRoomCount(),
      });
    });
  }

  const close = async () => {
    clearInterval(pruneInterval);
    roomManager.destroyAll();
    await new Promise<void>((resolve) => {
      io.close(() => resolve());
    });
    if (httpServer.listening) {
      await new Promise<void>((resolve) => {
        httpServer.close(() => resolve());
      });
    }
  };

  return { app, httpServer, io, roomManager, close };
}

// Start directly when executed as main entry
const isMain =
  process.argv[1] &&
  (process.argv[1].endsWith('index.ts') || process.argv[1].endsWith('index.js'));

if (isMain) {
  const port = Number(process.env.PORT || 3001);
  const handle = createAppServer();
  handle.httpServer.listen(port, '0.0.0.0', () => {
    console.log(`[Lumen Play] Server listening on http://0.0.0.0:${port}`);
  });
}
