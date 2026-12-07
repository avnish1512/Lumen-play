import type { Server, Socket } from 'socket.io';
import { RATE_LIMITS } from '../shared/constants.js';
import { SOCKET_EVENTS } from '../shared/events.js';
import type {
  ClockPingPayload,
  Difficulty,
  GameId,
  MatchStartPayload,
  MotionFrame,
  NeutralPose,
  RoomCreateAck,
  RoomCreatePayload,
  RoomJoinAck,
  RoomJoinPayload,
  Score,
  Swing,
  Touch,
} from '../shared/types.js';
import { RoomManager } from './roomManager.js';

interface RateWindow {
  count: number;
  resetAt: number;
}

export function attachSocketHandlers(io: Server, manager: RoomManager): void {
  const createLimits = new Map<string, RateWindow>();
  const messageLimits = new Map<string, RateWindow>();

  function checkRateLimit(map: Map<string, RateWindow>, key: string, max: number, windowMs: number): boolean {
    const now = Date.now();
    const entry = map.get(key);
    if (!entry || now >= entry.resetAt) {
      map.set(key, { count: 1, resetAt: now + windowMs });
      return true;
    }
    if (entry.count >= max) {
      return false;
    }
    entry.count += 1;
    return true;
  }

  io.on('connection', (socket: Socket) => {
    const allowMessage = () =>
      checkRateLimit(messageLimits, socket.id, RATE_LIMITS.MESSAGE_MAX_PER_SEC, 1000);

    socket.on(
      SOCKET_EVENTS.ROOM_CREATE,
      (payload: RoomCreatePayload, ack?: (res: RoomCreateAck) => void) => {
        if (!checkRateLimit(createLimits, socket.id, RATE_LIMITS.ROOM_CREATE_MAX_PER_MIN, 60_000)) {
          ack?.({ ok: false, error: 'Too many rooms created. Please wait a minute.' });
          return;
        }
        const res = manager.createRoom(socket.id, payload);
        if (res.ok && res.code) {
          socket.join(res.code);
        }
        ack?.(res);
        if (res.ok && res.room) {
          io.to(res.room.code).emit(SOCKET_EVENTS.ROOM_STATE, res.room);
        }
      }
    );

    socket.on(
      SOCKET_EVENTS.ROOM_JOIN,
      (payload: RoomJoinPayload, ack?: (res: RoomJoinAck) => void) => {
        if (!allowMessage()) {
          ack?.({ ok: false, error: 'Rate limit exceeded' });
          return;
        }
        const res = manager.joinRoom(socket.id, payload);
        if (res.ok && res.room) {
          socket.join(res.room.code);
        }
        ack?.(res);
      }
    );

    socket.on(SOCKET_EVENTS.GAME_SELECT, (payload: { game: GameId; difficulty?: Difficulty }) => {
      if (!allowMessage()) return;
      manager.selectGame(socket.id, payload.game, payload.difficulty);
    });

    socket.on(SOCKET_EVENTS.CTRL_CALIBRATE, (neutral: NeutralPose) => {
      if (!allowMessage()) return;
      manager.setPlayerCalibrated(socket.id, neutral);
    });

    socket.on(SOCKET_EVENTS.CTRL_READY, (ready: boolean) => {
      if (!allowMessage()) return;
      manager.setPlayerReady(socket.id, Boolean(ready));
    });

    socket.on(SOCKET_EVENTS.CTRL_MOTION, (frame: MotionFrame) => {
      if (!allowMessage()) return;
      const ctx = manager.getSocketContext(socket.id);
      if (!ctx || !ctx.player) return;
      manager.touchActivity(socket.id);
      // Volatile relay to host only (never broadcast motion to everyone)
      io.to(ctx.room.hostSocketId).volatile.emit(SOCKET_EVENTS.CTRL_MOTION, {
        token: ctx.player.token,
        seat: ctx.player.seat,
        frame,
      });
    });

    socket.on(SOCKET_EVENTS.CTRL_SWING, (swing: Swing) => {
      if (!allowMessage()) return;
      const ctx = manager.getSocketContext(socket.id);
      if (!ctx || !ctx.player) return;
      manager.touchActivity(socket.id);
      io.to(ctx.room.hostSocketId).emit(SOCKET_EVENTS.CTRL_SWING, {
        token: ctx.player.token,
        seat: ctx.player.seat,
        swing,
      });
    });

    socket.on(SOCKET_EVENTS.CTRL_TOUCH, (touch: Touch) => {
      if (!allowMessage()) return;
      const ctx = manager.getSocketContext(socket.id);
      if (!ctx || !ctx.player) return;
      manager.touchActivity(socket.id);
      io.to(ctx.room.hostSocketId).emit(SOCKET_EVENTS.CTRL_TOUCH, {
        token: ctx.player.token,
        seat: ctx.player.seat,
        touch,
      });
    });

    socket.on(SOCKET_EVENTS.MATCH_START, (payload: Partial<MatchStartPayload>) => {
      if (!allowMessage()) return;
      const ctx = manager.getSocketContext(socket.id);
      if (!ctx || !ctx.isHost) return;
      manager.setRoomStatus(socket.id, 'playing', payload.difficulty);
      io.to(ctx.room.code).emit(SOCKET_EVENTS.MATCH_START, {
        code: ctx.room.code,
        firstServer: payload.firstServer ?? 'near',
        turnSeat: payload.turnSeat ?? 0,
        difficulty: payload.difficulty ?? ctx.room.difficulty,
      });
    });

    socket.on(SOCKET_EVENTS.MATCH_SCORE, (score: Score) => {
      if (!allowMessage()) return;
      const ctx = manager.getSocketContext(socket.id);
      if (!ctx || !ctx.isHost) return;
      manager.touchActivity(socket.id);
      if (score.winner !== null && score.winner !== undefined && ctx.room.status !== 'ended') {
        manager.setRoomStatus(socket.id, 'ended');
      }
      io.to(ctx.room.code).emit(SOCKET_EVENTS.MATCH_SCORE, score);
    });

    socket.on(SOCKET_EVENTS.MATCH_REMATCH, () => {
      if (!allowMessage()) return;
      const ctx = manager.getSocketContext(socket.id);
      if (!ctx || !ctx.isHost) return;
      manager.setRoomStatus(socket.id, 'playing');
      io.to(ctx.room.code).emit(SOCKET_EVENTS.MATCH_REMATCH, { code: ctx.room.code });
    });

    socket.on(
      SOCKET_EVENTS.CLOCK_PING,
      (payload: ClockPingPayload, ack?: (res: ClockPingPayload) => void) => {
        const res: ClockPingPayload = {
          clientTime: payload?.clientTime ?? Date.now(),
          serverTime: Date.now(),
        };
        if (ack) {
          ack(res);
        } else {
          socket.emit(SOCKET_EVENTS.CLOCK_PING, res);
        }
      }
    );

    socket.on(SOCKET_EVENTS.ROOM_LEAVE, () => {
      const ctx = manager.getSocketContext(socket.id);
      if (ctx) {
        socket.leave(ctx.room.code);
      }
      manager.leaveRoom(socket.id);
    });

    socket.on('disconnect', () => {
      messageLimits.delete(socket.id);
      manager.handleDisconnect(socket.id);
    });
  });
}
