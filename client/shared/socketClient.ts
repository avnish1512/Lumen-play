import { io, type Socket } from 'socket.io-client';
import { CLOCK_PING_INTERVAL_MS } from '../../shared/constants.js';
import { SOCKET_EVENTS } from '../../shared/events.js';
import type { ClockPingPayload } from '../../shared/types.js';

export interface ClockSyncState {
  pingMs: number;
  clockOffsetMs: number; // host/server - local
}

class SocketClientManager {
  private socket: Socket | null = null;
  private pingTimer: ReturnType<typeof setInterval> | null = null;
  private syncState: ClockSyncState = { pingMs: 0, clockOffsetMs: 0 };
  private syncListeners = new Set<(state: ClockSyncState) => void>();

  public getServerUrl(): string | undefined {
    const raw = import.meta.env.VITE_SERVER_URL?.trim();
    return raw ? raw.replace(/\/+$/, '') : undefined;
  }

  public connect(): Socket {
    if (this.socket) {
      if (!this.socket.connected) {
        this.socket.connect();
      }
      return this.socket;
    }

    const serverUrl = this.getServerUrl();
    this.socket = io(serverUrl, {
      transports: ['websocket', 'polling'],
      reconnection: true,
      reconnectionDelay: 500,
      reconnectionDelayMax: 3000,
    });

    this.socket.on('connect', () => {
      this.measurePing();
      if (!this.pingTimer) {
        this.pingTimer = setInterval(() => this.measurePing(), CLOCK_PING_INTERVAL_MS);
      }
    });

    this.socket.on('disconnect', () => {
      if (this.pingTimer) {
        clearInterval(this.pingTimer);
        this.pingTimer = null;
      }
    });

    return this.socket;
  }

  public getSocket(): Socket | null {
    return this.socket;
  }

  public getSyncState(): ClockSyncState {
    return { ...this.syncState };
  }

  public getSyncedTime(): number {
    return Date.now() + this.syncState.clockOffsetMs;
  }

  public onSyncUpdate(cb: (state: ClockSyncState) => void): () => void {
    this.syncListeners.add(cb);
    cb(this.getSyncState());
    return () => this.syncListeners.delete(cb);
  }

  private measurePing(): void {
    if (!this.socket || !this.socket.connected) return;
    const t0 = Date.now();
    this.socket.emit(
      SOCKET_EVENTS.CLOCK_PING,
      { clientTime: t0 } satisfies ClockPingPayload,
      (res: ClockPingPayload) => {
        const t1 = Date.now();
        const rtt = Math.max(0, t1 - t0);
        const serverTime = res?.serverTime ?? t1;
        const offset = serverTime - (t0 + rtt / 2);
        this.syncState = {
          pingMs: Math.round(rtt),
          clockOffsetMs: Math.round(offset),
        };
        for (const cb of this.syncListeners) {
          cb(this.getSyncState());
        }
      }
    );
  }

  public saveSession(code: string, token: string, name: string): void {
    try {
      sessionStorage.setItem(
        `lumen_session_${code.toUpperCase()}`,
        JSON.stringify({ code: code.toUpperCase(), token, name, savedAt: Date.now() })
      );
    } catch {
      // Ignore storage errors
    }
  }

  public loadSession(code: string): { code: string; token: string; name: string } | null {
    try {
      const raw = sessionStorage.getItem(`lumen_session_${code.toUpperCase()}`);
      if (!raw) return null;
      const parsed = JSON.parse(raw);
      if (parsed?.token) return parsed;
    } catch {
      // Ignore
    }
    return null;
  }
}

export const socketClient = new SocketClientManager();
