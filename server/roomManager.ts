import crypto from 'node:crypto';
import {
  GAME_META,
  REJOIN_WINDOW_MS,
  ROOM_CODE_ALPHABET,
  ROOM_CODE_LENGTH,
  ROOM_IDLE_EXPIRY_MS,
} from '../shared/constants.js';
import type {
  Difficulty,
  GameId,
  Mode,
  NeutralPose,
  Player,
  PlayerSide,
  Room,
  RoomCreateAck,
  RoomCreatePayload,
  RoomJoinAck,
  RoomJoinPayload,
} from '../shared/types.js';

export interface InternalRoom extends Room {
  hostSocketId: string;
  playerSockets: Map<string, string>; // token -> socketId
  disconnectTimers: Map<string, ReturnType<typeof setTimeout>>;
  hostDisconnectTimer?: ReturnType<typeof setTimeout>;
}

export function generateRoomCode(existingCodes: Set<string>): string {
  for (let attempt = 0; attempt < 200; attempt++) {
    let code = '';
    for (let i = 0; i < ROOM_CODE_LENGTH; i++) {
      const idx = crypto.randomInt(0, ROOM_CODE_ALPHABET.length);
      code += ROOM_CODE_ALPHABET[idx];
    }
    if (!existingCodes.has(code)) {
      return code;
    }
  }
  throw new Error('Failed to generate unique room code');
}

export function generateToken(): string {
  return crypto.randomBytes(12).toString('hex');
}

export function normalizeCode(code: string): string {
  return code.trim().toUpperCase();
}

export class RoomManager {
  private rooms = new Map<string, InternalRoom>();
  private socketToRoom = new Map<string, { code: string; token: string; isHost: boolean }>();
  private onRoomChanged?: (room: Room) => void;
  private onRoomClosed?: (code: string, reason: string) => void;

  constructor(options?: {
    onRoomChanged?: (room: Room) => void;
    onRoomClosed?: (code: string, reason: string) => void;
  }) {
    this.onRoomChanged = options?.onRoomChanged;
    this.onRoomClosed = options?.onRoomClosed;
  }

  public getRoomCount(): number {
    return this.rooms.size;
  }

  public getRoom(code: string): InternalRoom | undefined {
    return this.rooms.get(normalizeCode(code));
  }

  public toPublicRoom(room: InternalRoom): Room {
    return {
      code: room.code,
      mode: room.mode,
      game: room.game,
      status: room.status,
      hostId: room.hostId,
      players: room.players.map((p) => ({ ...p })),
      lastActivity: room.lastActivity,
      difficulty: room.difficulty,
      pauseReason: room.pauseReason,
      pauseDeadline: room.pauseDeadline,
    };
  }

  public createRoom(socketId: string, payload: RoomCreatePayload, now = Date.now()): RoomCreateAck {
    const existingCodes = new Set(this.rooms.keys());
    const code = generateRoomCode(existingCodes);
    const hostToken = generateToken();

    const players: Player[] = [];
    const hostPlays =
      payload.hostPlays !== undefined
        ? payload.hostPlays
        : payload.mode === 'online';

    if (hostPlays) {
      players.push({
        token: hostToken,
        name: (payload.hostName || 'Host').trim().slice(0, 20) || 'Host',
        side: 'near',
        seat: 0,
        connected: true,
        ready: true,
        isHost: true,
        neutral: null,
      });
    }

    const room: InternalRoom = {
      code,
      mode: payload.mode,
      game: payload.game,
      status: 'lobby',
      hostId: hostToken,
      players,
      lastActivity: now,
      difficulty: payload.difficulty ?? 'medium',
      hostSocketId: socketId,
      playerSockets: new Map(),
      disconnectTimers: new Map(),
    };

    if (hostPlays) {
      room.playerSockets.set(hostToken, socketId);
    }

    this.rooms.set(code, room);
    this.socketToRoom.set(socketId, { code, token: hostToken, isHost: true });

    return {
      ok: true,
      code,
      token: hostToken,
      room: this.toPublicRoom(room),
    };
  }

  public joinRoom(socketId: string, payload: RoomJoinPayload, now = Date.now()): RoomJoinAck {
    const code = normalizeCode(payload.code || '');
    const room = this.rooms.get(code);
    if (!room) {
      return { ok: false, error: 'Room not found. Check the 4-letter code.' };
    }

    room.lastActivity = now;

    // Attempt rejoin by token
    if (payload.token) {
      const existing = room.players.find((p) => p.token === payload.token);
      if (existing) {
        const timer = room.disconnectTimers.get(existing.token);
        if (timer) {
          clearTimeout(timer);
          room.disconnectTimers.delete(existing.token);
        }
        existing.connected = true;
        if (payload.name?.trim()) {
          existing.name = payload.name.trim().slice(0, 20);
        }
        room.playerSockets.set(existing.token, socketId);
        if (existing.isHost) {
          room.hostSocketId = socketId;
          if (room.hostDisconnectTimer) {
            clearTimeout(room.hostDisconnectTimer);
            room.hostDisconnectTimer = undefined;
          }
          if (room.status === 'paused') {
            room.status = 'playing';
            room.pauseReason = undefined;
            room.pauseDeadline = undefined;
          }
        }
        this.socketToRoom.set(socketId, {
          code,
          token: existing.token,
          isHost: Boolean(existing.isHost),
        });
        this.emitRoomState(room);
        return {
          ok: true,
          seat: existing.seat,
          token: existing.token,
          side: existing.side,
          room: this.toPublicRoom(room),
        };
      }
      // Check if host token is reconnecting in couch/solo mode
      if (payload.token === room.hostId) {
        room.hostSocketId = socketId;
        if (room.hostDisconnectTimer) {
          clearTimeout(room.hostDisconnectTimer);
          room.hostDisconnectTimer = undefined;
        }
        if (room.status === 'paused') {
          room.status = 'playing';
          room.pauseReason = undefined;
          room.pauseDeadline = undefined;
        }
        this.socketToRoom.set(socketId, { code, token: room.hostId, isHost: true });
        this.emitRoomState(room);
        return {
          ok: true,
          seat: -1,
          token: room.hostId,
          room: this.toPublicRoom(room),
        };
      }
    }

    // New player join
    const maxPlayers = this.getMaxPlayersForRoom(room);
    if (room.players.length >= maxPlayers) {
      return { ok: false, error: 'Room is full.' };
    }
    if (room.status === 'playing' || room.status === 'paused') {
      return { ok: false, error: 'Match is already in progress.' };
    }

    const usedSeats = new Set(room.players.map((p) => p.seat));
    let seat = 0;
    while (usedSeats.has(seat)) seat++;

    const side: PlayerSide = seat % 2 === 0 ? 'near' : 'far';
    const token = generateToken();
    const cleanName = (payload.name || `Player ${seat + 1}`).trim().slice(0, 20) || `Player ${seat + 1}`;

    const player: Player = {
      token,
      name: cleanName,
      side,
      seat,
      connected: true,
      ready: false,
      isHost: false,
      neutral: null,
    };

    room.players.push(player);
    room.players.sort((a, b) => a.seat - b.seat);
    room.playerSockets.set(token, socketId);
    this.socketToRoom.set(socketId, { code, token, isHost: false });

    this.emitRoomState(room);
    return {
      ok: true,
      seat: player.seat,
      token,
      side: player.side,
      room: this.toPublicRoom(room),
    };
  }

  private getMaxPlayersForRoom(room: InternalRoom): number {
    if (room.mode === 'solo') return 1;
    return GAME_META[room.game].maxPlayers;
  }

  public selectGame(socketId: string, game: GameId, difficulty?: Difficulty, now = Date.now()): Room | null {
    const link = this.socketToRoom.get(socketId);
    if (!link || !link.isHost) return null;
    const room = this.rooms.get(link.code);
    if (!room) return null;

    room.game = game;
    if (difficulty) {
      room.difficulty = difficulty;
    }
    room.lastActivity = now;

    // Trim extra players if switching from Bowling (4p) to a 2p game in lobby
    const maxPlayers = this.getMaxPlayersForRoom(room);
    if (room.players.length > maxPlayers) {
      room.players = room.players.slice(0, maxPlayers);
    }

    this.emitRoomState(room);
    return this.toPublicRoom(room);
  }

  public setPlayerCalibrated(socketId: string, neutral: NeutralPose, now = Date.now()): void {
    const link = this.socketToRoom.get(socketId);
    if (!link) return;
    const room = this.rooms.get(link.code);
    if (!room) return;
    const player = room.players.find((p) => p.token === link.token);
    if (!player) return;

    player.neutral = neutral;
    room.lastActivity = now;
    this.emitRoomState(room);
  }

  public setPlayerReady(socketId: string, ready: boolean, now = Date.now()): void {
    const link = this.socketToRoom.get(socketId);
    if (!link) return;
    const room = this.rooms.get(link.code);
    if (!room) return;
    const player = room.players.find((p) => p.token === link.token);
    if (!player) return;

    player.ready = ready;
    room.lastActivity = now;
    this.emitRoomState(room);
  }

  public setRoomStatus(
    socketId: string,
    status: Room['status'],
    difficulty?: Difficulty,
    now = Date.now()
  ): Room | null {
    const link = this.socketToRoom.get(socketId);
    if (!link || !link.isHost) return null;
    const room = this.rooms.get(link.code);
    if (!room) return null;

    room.status = status;
    if (difficulty) room.difficulty = difficulty;
    room.pauseReason = undefined;
    room.pauseDeadline = undefined;
    room.lastActivity = now;
    this.emitRoomState(room);
    return this.toPublicRoom(room);
  }

  public touchActivity(socketId: string, now = Date.now()): void {
    const link = this.socketToRoom.get(socketId);
    if (!link) return;
    const room = this.rooms.get(link.code);
    if (room) {
      room.lastActivity = now;
    }
  }

  public getSocketContext(socketId: string): {
    room: InternalRoom;
    token: string;
    isHost: boolean;
    player?: Player;
  } | null {
    const link = this.socketToRoom.get(socketId);
    if (!link) return null;
    const room = this.rooms.get(link.code);
    if (!room) return null;
    const player = room.players.find((p) => p.token === link.token);
    return { room, token: link.token, isHost: link.isHost, player };
  }

  public leaveRoom(socketId: string): void {
    const link = this.socketToRoom.get(socketId);
    if (!link) return;
    this.socketToRoom.delete(socketId);

    const room = this.rooms.get(link.code);
    if (!room) return;

    if (link.isHost) {
      this.destroyRoom(room.code, 'Host left the room.');
      return;
    }

    const timer = room.disconnectTimers.get(link.token);
    if (timer) {
      clearTimeout(timer);
      room.disconnectTimers.delete(link.token);
    }
    room.playerSockets.delete(link.token);
    room.players = room.players.filter((p) => p.token !== link.token);
    room.lastActivity = Date.now();
    this.emitRoomState(room);
  }

  public handleDisconnect(socketId: string, rejoinWindowMs = REJOIN_WINDOW_MS): void {
    const link = this.socketToRoom.get(socketId);
    if (!link) return;
    this.socketToRoom.delete(socketId);

    const room = this.rooms.get(link.code);
    if (!room) return;

    if (link.isHost) {
      if (room.status === 'playing') {
        room.status = 'paused';
        room.pauseReason = 'Host disconnected. Waiting up to 30s for reconnect...';
        room.pauseDeadline = Date.now() + rejoinWindowMs;
        this.emitRoomState(room);

        if (room.hostDisconnectTimer) clearTimeout(room.hostDisconnectTimer);
        room.hostDisconnectTimer = setTimeout(() => {
          const current = this.rooms.get(room.code);
          if (current && current.status === 'paused') {
            current.status = 'ended';
            current.pauseReason = 'Host did not reconnect in time.';
            current.pauseDeadline = undefined;
            this.emitRoomState(current);
          }
        }, rejoinWindowMs);
      } else {
        // In lobby or ended, keep room briefly for host reconnect
        if (room.hostDisconnectTimer) clearTimeout(room.hostDisconnectTimer);
        room.hostDisconnectTimer = setTimeout(() => {
          this.destroyRoom(room.code, 'Host disconnected.');
        }, rejoinWindowMs);
      }
      const hostPlayer = room.players.find((p) => p.token === link.token);
      if (hostPlayer) {
        hostPlayer.connected = false;
        this.emitRoomState(room);
      }
      return;
    }

    const player = room.players.find((p) => p.token === link.token);
    if (!player) return;

    player.connected = false;
    room.playerSockets.delete(link.token);
    this.emitRoomState(room);

    const existingTimer = room.disconnectTimers.get(link.token);
    if (existingTimer) clearTimeout(existingTimer);

    const timer = setTimeout(() => {
      const current = this.rooms.get(room.code);
      if (!current) return;
      const p = current.players.find((item) => item.token === link.token);
      if (p && !p.connected) {
        current.disconnectTimers.delete(link.token);
        // In lobby, free the seat after 30s; during play, keep score seat or notify
        if (current.status === 'lobby') {
          current.players = current.players.filter((item) => item.token !== link.token);
        }
        this.emitRoomState(current);
      }
    }, rejoinWindowMs);

    room.disconnectTimers.set(link.token, timer);
  }

  public pruneIdleRooms(now = Date.now(), maxIdleMs = ROOM_IDLE_EXPIRY_MS): string[] {
    const expired: string[] = [];
    for (const [code, room] of this.rooms.entries()) {
      if (now - room.lastActivity >= maxIdleMs) {
        expired.push(code);
        this.destroyRoom(code, 'Room expired due to inactivity.');
      }
    }
    return expired;
  }

  public destroyRoom(code: string, reason = 'Room closed'): void {
    const room = this.rooms.get(code);
    if (!room) return;

    for (const timer of room.disconnectTimers.values()) {
      clearTimeout(timer);
    }
    room.disconnectTimers.clear();
    if (room.hostDisconnectTimer) {
      clearTimeout(room.hostDisconnectTimer);
    }

    for (const [sockId, link] of this.socketToRoom.entries()) {
      if (link.code === code) {
        this.socketToRoom.delete(sockId);
      }
    }

    this.rooms.delete(code);
    this.onRoomClosed?.(code, reason);
  }

  public destroyAll(): void {
    for (const code of Array.from(this.rooms.keys())) {
      this.destroyRoom(code, 'Server shutting down');
    }
  }

  private emitRoomState(room: InternalRoom): void {
    this.onRoomChanged?.(this.toPublicRoom(room));
  }
}
