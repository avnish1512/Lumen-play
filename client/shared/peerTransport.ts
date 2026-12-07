import { Peer, type DataConnection } from 'peerjs';
import {
  GAME_META,
  REJOIN_WINDOW_MS,
  ROOM_CODE_ALPHABET,
  ROOM_CODE_LENGTH,
} from '../../shared/constants.js';
import { SOCKET_EVENTS } from '../../shared/events.js';
import type {
  Difficulty,
  GameId,
  MatchStartPayload,
  NeutralPose,
  Player,
  PlayerSide,
  Room,
  RoomCreateAck,
  RoomCreatePayload,
  RoomJoinAck,
  RoomJoinPayload,
  Score,
} from '../../shared/types.js';

export interface TransportSocket {
  connected: boolean;
  connect(): unknown;
  disconnect(): void;
  on(event: string, cb: (...args: any[]) => void): unknown;
  off(event: string, cb?: (...args: any[]) => void): unknown;
  emit(event: string, ...args: any[]): unknown;
  volatile: {
    emit(event: string, ...args: any[]): unknown;
  };
}

interface WireMessage {
  kind: 'event' | 'ack';
  event?: string;
  payload?: unknown;
  ackId?: string;
}

const PEER_PREFIX = 'lumen-play-v1-';

function randomCode(): string {
  let code = '';
  for (let i = 0; i < ROOM_CODE_LENGTH; i++) {
    code += ROOM_CODE_ALPHABET[Math.floor(Math.random() * ROOM_CODE_ALPHABET.length)];
  }
  return code;
}

function randomToken(): string {
  const bytes = new Uint8Array(12);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

const ICE_CONFIG: RTCConfiguration = {
  iceServers: [
    { urls: 'stun:stun.l.google.com:19302' },
    { urls: 'stun:stun1.l.google.com:19302' },
    { urls: 'stun:global.stun.twilio.com:3478' },
  ],
};

/**
 * Browser-to-browser WebRTC transport using PeerJS signaling.
 * Allows Couch Play, Online with friends, and Solo + Phone QR pairing
 * on static hosts like Vercel with zero external Node/Socket.IO server.
 */
export class PeerTransportSocket implements TransportSocket {
  public connected = false;
  public volatile: { emit: (event: string, ...args: any[]) => void };

  private listeners = new Map<string, Set<(...args: any[]) => void>>();
  private peer: Peer | null = null;
  private hostRoom: Room | null = null;
  private hostToken: string | null = null;
  private hostConns = new Map<string, DataConnection>(); // peerId -> conn
  private connToToken = new Map<string, string>(); // peerId -> player token
  private disconnectTimers = new Map<string, ReturnType<typeof setTimeout>>();

  private clientConn: DataConnection | null = null;
  private pendingAcks = new Map<string, (res: unknown) => void>();

  constructor() {
    this.volatile = {
      emit: (event: string, ...args: any[]) => this.emit(event, ...args),
    };
  }

  public connect(): this {
    return this;
  }

  public disconnect(): void {
    this.cleanupHost();
    this.cleanupClient();
    this.connected = false;
    this.trigger('disconnect');
  }

  public on(event: string, cb: (...args: any[]) => void): this {
    let set = this.listeners.get(event);
    if (!set) {
      set = new Set();
      this.listeners.set(event, set);
    }
    set.add(cb);
    return this;
  }

  public off(event: string, cb?: (...args: any[]) => void): this {
    if (!cb) {
      this.listeners.delete(event);
      return this;
    }
    this.listeners.get(event)?.delete(cb);
    return this;
  }

  private trigger(event: string, ...args: unknown[]): void {
    const set = this.listeners.get(event);
    if (!set) return;
    for (const cb of set) {
      cb(...args);
    }
  }

  public emit(event: string, ...args: any[]): this {
    const maybeAck = args.length > 0 && typeof args[args.length - 1] === 'function'
      ? (args.pop() as (res: unknown) => void)
      : undefined;
    const payload = args[0];

    if (event === SOCKET_EVENTS.ROOM_CREATE) {
      this.handleCreateRoom(payload as RoomCreatePayload, maybeAck as ((res: RoomCreateAck) => void) | undefined);
      return this;
    }

    if (event === SOCKET_EVENTS.ROOM_JOIN) {
      this.handleJoinRoom(payload as RoomJoinPayload, maybeAck as ((res: RoomJoinAck) => void) | undefined);
      return this;
    }

    if (event === SOCKET_EVENTS.CLOCK_PING) {
      if (this.hostRoom) {
        maybeAck?.({ clientTime: payload?.clientTime ?? Date.now(), serverTime: Date.now() });
      } else if (this.clientConn?.open) {
        this.sendRpc(this.clientConn, event, payload, maybeAck);
      }
      return this;
    }

    // Host-side events
    if (this.hostRoom) {
      this.handleHostOutbound(event, payload);
      return this;
    }

    // Controller-side events
    if (this.clientConn?.open) {
      if (event === SOCKET_EVENTS.ROOM_LEAVE) {
        this.clientConn.send({ kind: 'event', event, payload } satisfies WireMessage);
        this.cleanupClient();
      } else {
        this.sendRpc(this.clientConn, event, payload, maybeAck);
      }
    }
    return this;
  }

  private sendRpc(
    conn: DataConnection,
    event: string,
    payload: unknown,
    ack?: (res: unknown) => void
  ): void {
    if (ack) {
      const ackId = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
      this.pendingAcks.set(ackId, ack);
      conn.send({ kind: 'event', event, payload, ackId } satisfies WireMessage);
      setTimeout(() => {
        if (this.pendingAcks.has(ackId)) {
          this.pendingAcks.delete(ackId);
        }
      }, 15000);
    } else {
      conn.send({ kind: 'event', event, payload } satisfies WireMessage);
    }
  }

  private handleCreateRoom(
    payload: RoomCreatePayload,
    ack?: (res: RoomCreateAck) => void,
    attempt = 0
  ): void {
    this.cleanupHost();
    const code = randomCode();
    const peer = new Peer(`${PEER_PREFIX}${code}`, {
      debug: 0,
      config: ICE_CONFIG,
    });
    this.peer = peer;

    let opened = false;

    peer.on('open', () => {
      opened = true;
      this.connected = true;
      const hostToken = randomToken();
      this.hostToken = hostToken;
      const hostPlays =
        payload.hostPlays !== undefined ? payload.hostPlays : payload.mode === 'online';

      const players: Player[] = hostPlays
        ? [
            {
              token: hostToken,
              name: (payload.hostName || 'Host').trim().slice(0, 20) || 'Host',
              side: 'near',
              seat: 0,
              connected: true,
              ready: true,
              isHost: true,
              neutral: null,
            },
          ]
        : [];

      this.hostRoom = {
        code,
        mode: payload.mode,
        game: payload.game,
        status: 'lobby',
        hostId: hostToken,
        players,
        lastActivity: Date.now(),
        difficulty: payload.difficulty ?? 'medium',
      };

      this.trigger('connect');
      this.trigger(SOCKET_EVENTS.ROOM_STATE, this.cloneRoom());
      ack?.({ ok: true, code, token: hostToken, room: this.cloneRoom() });
    });

    peer.on('connection', (conn) => {
      this.attachHostConnection(conn);
    });

    peer.on('error', (err) => {
      if (!opened && err?.type === 'unavailable-id' && attempt < 5) {
        peer.destroy();
        this.handleCreateRoom(payload, ack, attempt + 1);
        return;
      }
      if (!opened) {
        ack?.({
          ok: false,
          error: `Peer signaling error (${err?.type || 'network'}). Please retry.`,
        });
      }
    });
  }

  private attachHostConnection(conn: DataConnection): void {
    this.hostConns.set(conn.peer, conn);

    conn.on('data', (raw) => {
      const msg = raw as WireMessage;
      if (!msg || msg.kind !== 'event' || !msg.event) return;
      this.handleHostInbound(conn, msg.event, msg.payload, msg.ackId);
    });

    conn.on('close', () => {
      this.hostConns.delete(conn.peer);
      const token = this.connToToken.get(conn.peer);
      this.connToToken.delete(conn.peer);
      if (!token || !this.hostRoom) return;

      const player = this.hostRoom.players.find((p) => p.token === token);
      if (!player) return;
      player.connected = false;
      this.broadcastRoomState();

      const prevTimer = this.disconnectTimers.get(token);
      if (prevTimer) clearTimeout(prevTimer);
      const timer = setTimeout(() => {
        if (!this.hostRoom) return;
        const p = this.hostRoom.players.find((item) => item.token === token);
        if (p && !p.connected && this.hostRoom.status === 'lobby') {
          this.hostRoom.players = this.hostRoom.players.filter((item) => item.token !== token);
          this.broadcastRoomState();
        }
      }, REJOIN_WINDOW_MS);
      this.disconnectTimers.set(token, timer);
    });
  }

  private handleHostInbound(
    conn: DataConnection,
    event: string,
    payload: any,
    ackId?: string
  ): void {
    if (!this.hostRoom) return;
    const room = this.hostRoom;
    room.lastActivity = Date.now();

    const reply = (data: unknown) => {
      if (ackId && conn.open) {
        conn.send({ kind: 'ack', ackId, payload: data } satisfies WireMessage);
      }
    };

    if (event === SOCKET_EVENTS.CLOCK_PING) {
      reply({ clientTime: payload?.clientTime ?? Date.now(), serverTime: Date.now() });
      return;
    }

    if (event === SOCKET_EVENTS.ROOM_JOIN) {
      const req = payload as RoomJoinPayload;
      if (req.token) {
        const existing = room.players.find((p) => p.token === req.token);
        if (existing) {
          const timer = this.disconnectTimers.get(existing.token);
          if (timer) {
            clearTimeout(timer);
            this.disconnectTimers.delete(existing.token);
          }
          existing.connected = true;
          if (req.name?.trim()) existing.name = req.name.trim().slice(0, 20);
          this.connToToken.set(conn.peer, existing.token);
          this.broadcastRoomState();
          reply({
            ok: true,
            seat: existing.seat,
            token: existing.token,
            side: existing.side,
            room: this.cloneRoom(),
          } satisfies RoomJoinAck);
          return;
        }
      }

      const maxPlayers = room.mode === 'solo' ? 1 : GAME_META[room.game].maxPlayers;
      if (room.players.length >= maxPlayers) {
        reply({ ok: false, error: 'Room is full.' } satisfies RoomJoinAck);
        return;
      }
      if (room.status === 'playing' || room.status === 'paused') {
        reply({ ok: false, error: 'Match is already in progress.' } satisfies RoomJoinAck);
        return;
      }

      const usedSeats = new Set(room.players.map((p) => p.seat));
      let seat = 0;
      while (usedSeats.has(seat)) seat++;
      const side: PlayerSide = seat % 2 === 0 ? 'near' : 'far';
      const token = randomToken();
      const name = (req.name || `Player ${seat + 1}`).trim().slice(0, 20) || `Player ${seat + 1}`;

      const player: Player = {
        token,
        name,
        side,
        seat,
        connected: true,
        ready: false,
        isHost: false,
        neutral: null,
      };
      room.players.push(player);
      room.players.sort((a, b) => a.seat - b.seat);
      this.connToToken.set(conn.peer, token);

      this.broadcastRoomState();
      reply({
        ok: true,
        seat: player.seat,
        token: player.token,
        side: player.side,
        room: this.cloneRoom(),
      } satisfies RoomJoinAck);
      return;
    }

    const token = this.connToToken.get(conn.peer);
    const player = token ? room.players.find((p) => p.token === token) : undefined;
    if (!player) return;

    if (event === SOCKET_EVENTS.CTRL_CALIBRATE) {
      player.neutral = payload as NeutralPose;
      this.broadcastRoomState();
    } else if (event === SOCKET_EVENTS.CTRL_READY) {
      player.ready = Boolean(payload);
      this.broadcastRoomState();
    } else if (event === SOCKET_EVENTS.CTRL_MOTION) {
      this.trigger(SOCKET_EVENTS.CTRL_MOTION, {
        token: player.token,
        seat: player.seat,
        frame: payload,
      });
    } else if (event === SOCKET_EVENTS.CTRL_SWING) {
      this.trigger(SOCKET_EVENTS.CTRL_SWING, {
        token: player.token,
        seat: player.seat,
        swing: payload,
      });
    } else if (event === SOCKET_EVENTS.CTRL_TOUCH) {
      this.trigger(SOCKET_EVENTS.CTRL_TOUCH, {
        token: player.token,
        seat: player.seat,
        touch: payload,
      });
    } else if (event === SOCKET_EVENTS.ROOM_LEAVE) {
      room.players = room.players.filter((p) => p.token !== player.token);
      this.connToToken.delete(conn.peer);
      this.broadcastRoomState();
    }
  }

  private handleHostOutbound(event: string, payload: any): void {
    if (!this.hostRoom) return;
    const room = this.hostRoom;

    if (event === SOCKET_EVENTS.GAME_SELECT) {
      room.game = payload.game as GameId;
      if (payload.difficulty) room.difficulty = payload.difficulty as Difficulty;
      const maxPlayers = room.mode === 'solo' ? 1 : GAME_META[room.game].maxPlayers;
      if (room.players.length > maxPlayers) {
        room.players = room.players.slice(0, maxPlayers);
      }
      this.broadcastRoomState();
    } else if (event === SOCKET_EVENTS.MATCH_START) {
      room.status = 'playing';
      if (payload?.difficulty) room.difficulty = payload.difficulty;
      this.broadcastRoomState();
      this.broadcastEvent(SOCKET_EVENTS.MATCH_START, {
        code: room.code,
        firstServer: payload?.firstServer ?? 'near',
        turnSeat: payload?.turnSeat ?? 0,
        difficulty: room.difficulty,
      } satisfies MatchStartPayload);
    } else if (event === SOCKET_EVENTS.MATCH_SCORE) {
      const score = payload as Score;
      if (score.winner !== null && score.winner !== undefined && room.status !== 'ended') {
        room.status = 'ended';
        this.broadcastRoomState();
      }
      this.broadcastEvent(SOCKET_EVENTS.MATCH_SCORE, score);
    } else if (event === SOCKET_EVENTS.MATCH_REMATCH) {
      room.status = 'playing';
      this.broadcastRoomState();
      this.broadcastEvent(SOCKET_EVENTS.MATCH_REMATCH, { code: room.code });
    } else if (event === SOCKET_EVENTS.ROOM_LEAVE) {
      this.broadcastEvent('room:closed', { code: room.code, reason: 'Host left the room.' });
      this.cleanupHost();
    }
  }

  private handleJoinRoom(payload: RoomJoinPayload, ack?: (res: RoomJoinAck) => void): void {
    const code = (payload.code || '').trim().toUpperCase();
    if (code.length !== 4) {
      ack?.({ ok: false, error: 'Enter the 4-letter room code.' });
      return;
    }

    this.cleanupClient();
    const peer = new Peer({ debug: 0, config: ICE_CONFIG });
    this.peer = peer;

    let done = false;
    const failTimeout = setTimeout(() => {
      if (done) return;
      done = true;
      ack?.({
        ok: false,
        error: 'Room not found or host is unreachable over WebRTC. Double-check the 4-letter code.',
      });
      this.cleanupClient();
    }, 12000);

    peer.on('open', () => {
      const conn = peer.connect(`${PEER_PREFIX}${code}`, { reliable: true });
      this.clientConn = conn;

      conn.on('open', () => {
        this.connected = true;
        this.trigger('connect');
        this.sendRpc(conn, SOCKET_EVENTS.ROOM_JOIN, payload, (res) => {
          if (done) return;
          done = true;
          clearTimeout(failTimeout);
          ack?.(res as RoomJoinAck);
        });
      });

      conn.on('data', (raw) => {
        const msg = raw as WireMessage;
        if (!msg) return;
        if (msg.kind === 'ack' && msg.ackId) {
          const cb = this.pendingAcks.get(msg.ackId);
          if (cb) {
            this.pendingAcks.delete(msg.ackId);
            cb(msg.payload);
          }
        } else if (msg.kind === 'event' && msg.event) {
          this.trigger(msg.event, msg.payload);
        }
      });

      conn.on('close', () => {
        this.connected = false;
        this.trigger('disconnect');
      });
    });

    peer.on('error', () => {
      if (done) return;
      done = true;
      clearTimeout(failTimeout);
      ack?.({
        ok: false,
        error: 'Room not found. Check the 4-letter code and ensure the host screen is open.',
      });
    });
  }

  private cloneRoom(): Room {
    return {
      ...this.hostRoom!,
      players: this.hostRoom!.players.map((p) => ({ ...p })),
    };
  }

  private broadcastRoomState(): void {
    if (!this.hostRoom) return;
    const pub = this.cloneRoom();
    this.trigger(SOCKET_EVENTS.ROOM_STATE, pub);
    this.broadcastEvent(SOCKET_EVENTS.ROOM_STATE, pub);
  }

  private broadcastEvent(event: string, payload: unknown): void {
    const msg: WireMessage = { kind: 'event', event, payload };
    for (const conn of this.hostConns.values()) {
      if (conn.open) {
        conn.send(msg);
      }
    }
  }

  private cleanupHost(): void {
    for (const timer of this.disconnectTimers.values()) {
      clearTimeout(timer);
    }
    this.disconnectTimers.clear();
    for (const conn of this.hostConns.values()) {
      conn.close();
    }
    this.hostConns.clear();
    this.connToToken.clear();
    this.hostRoom = null;
    this.hostToken = null;
    if (this.peer && !this.clientConn) {
      this.peer.destroy();
      this.peer = null;
    }
  }

  private cleanupClient(): void {
    if (this.clientConn) {
      this.clientConn.close();
      this.clientConn = null;
    }
    if (this.peer && !this.hostRoom) {
      this.peer.destroy();
      this.peer = null;
    }
    this.pendingAcks.clear();
  }
}
