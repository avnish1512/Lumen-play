import React, { useEffect, useMemo, useRef, useState } from 'react';
import { GAME_META, MOTION, PING_WARNING_MS } from '../../shared/constants.js';
import { SOCKET_EVENTS } from '../../shared/events.js';
import type {
  MotionFrame,
  Room,
  RoomJoinAck,
  Score,
  Touch,
} from '../../shared/types.js';
import { soundEngine } from '../shared/audio.js';
import { MotionProcessor } from '../shared/motion.js';
import { socketClient, type ClockSyncState } from '../shared/socketClient.js';
import { useWakeLockEffect } from '../shared/wakeLock.js';
import { MenuBackdrop } from '../display/MenuBackdrop.js';

interface ControllerAppProps {
  initialCode?: string;
  onExitHome: () => void;
}

function detectInAppBrowser(): boolean {
  if (typeof navigator === 'undefined') return false;
  const ua = navigator.userAgent || '';
  return /FBAN|FBAV|Instagram|Line\/|MicroMessenger|Snapchat|TikTok/i.test(ua);
}

export const ControllerApp: React.FC<ControllerAppProps> = ({
  initialCode = '',
  onExitHome,
}) => {
  const [code, setCode] = useState(initialCode.toUpperCase());
  const [name, setName] = useState('');
  const [joining, setJoining] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [room, setRoom] = useState<Room | null>(null);
  const [myToken, setMyToken] = useState<string | null>(null);
  const [mySeat, setMySeat] = useState<number>(0);
  const [score, setScore] = useState<Score | null>(null);
  const [sync, setSync] = useState<ClockSyncState>({ pingMs: 0, clockOffsetMs: 0 });

  // Motion & calibration state
  const [motionGranted, setMotionGranted] = useState<boolean>(false);
  const [motionAvailable, setMotionAvailable] = useState<boolean>(true);
  const [calibrating, setCalibrating] = useState<boolean>(false);
  const [calProgress, setCalProgress] = useState<number>(0);
  const [calibrated, setCalibrated] = useState<boolean>(false);
  const [swingFlash, setSwingFlash] = useState<boolean>(false);
  const [ripples, setRipples] = useState<Array<{ id: number; x: number; y: number }>>([]);
  const [curveVal, setCurveVal] = useState<number>(0);
  const [closedReason, setClosedReason] = useState<string | null>(null);

  const processorRef = useRef<MotionProcessor>(new MotionProcessor());
  const latestOrientationRef = useRef<{ alpha: number; beta: number; gamma: number }>({
    alpha: 0,
    beta: 0,
    gamma: 0,
  });
  const latestAccelRef = useRef<{ ax: number; ay: number; az: number }>({
    ax: 0,
    ay: 0,
    az: 0,
  });
  const lastEmitRef = useRef<number>(0);
  const inAppBrowser = useMemo(() => detectInAppBrowser(), []);

  useWakeLockEffect(Boolean(room));

  // Connect socket and listen for room/match events
  useEffect(() => {
    const socket = socketClient.connect();
    const unsubSync = socketClient.onSyncUpdate(setSync);

    const onRoomState = (nextRoom: Room) => {
      setRoom(nextRoom);
    };
    const onScore = (nextScore: Score) => {
      setScore(nextScore);
    };
    const onMatchStart = () => {
      soundEngine.vibrate([40, 40]);
    };
    const onMatchRematch = () => {
      setScore(null);
      soundEngine.vibrate(35);
    };
    const onRoomClosed = (payload: { reason?: string }) => {
      setClosedReason(payload?.reason || 'Room was closed.');
    };

    const onReconnect = () => {
      if (code && myToken) {
        socket.emit(
          SOCKET_EVENTS.ROOM_JOIN,
          { code, token: myToken, name: name || 'Player' },
          (res: RoomJoinAck) => {
            if (res.ok && res.room) {
              setRoom(res.room);
            }
          }
        );
      }
    };

    socket.on(SOCKET_EVENTS.ROOM_STATE, onRoomState);
    socket.on(SOCKET_EVENTS.MATCH_SCORE, onScore);
    socket.on(SOCKET_EVENTS.MATCH_START, onMatchStart);
    socket.on(SOCKET_EVENTS.MATCH_REMATCH, onMatchRematch);
    socket.on('room:closed', onRoomClosed);
    socket.on('connect', onReconnect);

    return () => {
      unsubSync();
      socket.off(SOCKET_EVENTS.ROOM_STATE, onRoomState);
      socket.off(SOCKET_EVENTS.MATCH_SCORE, onScore);
      socket.off(SOCKET_EVENTS.MATCH_START, onMatchStart);
      socket.off(SOCKET_EVENTS.MATCH_REMATCH, onMatchRematch);
      socket.off('room:closed', onRoomClosed);
      socket.off('connect', onReconnect);
    };
  }, [code, myToken, name]);

  // Attempt automatic session rejoin if initialCode matches saved sessionStorage token
  useEffect(() => {
    if (!initialCode) return;
    const saved = socketClient.loadSession(initialCode);
    if (saved) {
      setName(saved.name);
      const socket = socketClient.connect();
      socket.emit(
        SOCKET_EVENTS.ROOM_JOIN,
        { code: saved.code, token: saved.token, name: saved.name },
        (res: RoomJoinAck) => {
          if (res.ok && res.room && res.token) {
            setRoom(res.room);
            setMyToken(res.token);
            setMySeat(res.seat ?? 0);
          }
        }
      );
    }
  }, [initialCode]);

  // DeviceMotion + DeviceOrientation listeners (throttled to 30 Hz volatile)
  useEffect(() => {
    if (!room || !motionGranted) return;

    const onOrientation = (e: DeviceOrientationEvent) => {
      latestOrientationRef.current = {
        alpha: e.alpha ?? 0,
        beta: e.beta ?? 0,
        gamma: e.gamma ?? 0,
      };
    };

    const onMotion = (e: DeviceMotionEvent) => {
      const acc = e.acceleration ?? e.accelerationIncludingGravity;
      if (!acc) return;
      latestAccelRef.current = {
        ax: acc.x ?? 0,
        ay: acc.y ?? 0,
        az: acc.z ?? 0,
      };

      const now = Date.now();
      const syncedNow = socketClient.getSyncedTime();
      const frame: MotionFrame = {
        t: syncedNow,
        ax: latestAccelRef.current.ax,
        ay: latestAccelRef.current.ay,
        az: latestAccelRef.current.az,
        beta: latestOrientationRef.current.beta,
        gamma: latestOrientationRef.current.gamma,
        alpha: latestOrientationRef.current.alpha,
      };

      const proc = processorRef.current;
      const wasCalibrated = Boolean(proc.getNeutral());
      const res = proc.processFrame(frame);

      if (calibrating) {
        setCalProgress(proc.getCalibrationProgress(syncedNow));
        if (!wasCalibrated && res.calibrated) {
          setCalibrating(false);
          setCalibrated(true);
          const neutral = proc.getNeutral();
          if (neutral) {
            socketClient.getSocket()?.emit(SOCKET_EVENTS.CTRL_CALIBRATE, neutral);
            soundEngine.vibrate(40);
          }
        }
      }

      if (res.swing) {
        socketClient.getSocket()?.emit(SOCKET_EVENTS.CTRL_SWING, res.swing);
        soundEngine.vibrate(25);
        setSwingFlash(true);
        setTimeout(() => setSwingFlash(false), 180);
      }

      if (now - lastEmitRef.current >= MOTION.SAMPLE_INTERVAL_MS) {
        lastEmitRef.current = now;
        socketClient.getSocket()?.volatile.emit(SOCKET_EVENTS.CTRL_MOTION, frame);
      }
    };

    window.addEventListener('deviceorientation', onOrientation);
    window.addEventListener('devicemotion', onMotion);

    return () => {
      window.removeEventListener('deviceorientation', onOrientation);
      window.removeEventListener('devicemotion', onMotion);
    };
  }, [room, motionGranted, calibrating]);

  // Keyboard controls for remote laptop players in Online mode
  useEffect(() => {
    if (!room) return;
    let kx = 0;
    let ky = 0;
    const keys = new Set<string>();
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
      keys.add(e.code);
      if (e.code === 'Space') {
        e.preventDefault();
        sendTouch(
          room.game === 'bowling' ? 'throw' : room.game === 'air-hockey' ? 'strike' : 'forehand',
          room.game === 'bowling' ? { power: 900, curve: curveVal } : undefined
        );
      } else if (e.code === 'KeyF' || e.code === 'KeyJ') {
        sendTouch('forehand');
      } else if (e.code === 'KeyB' || e.code === 'KeyK') {
        sendTouch('backhand');
      } else if (e.code === 'KeyL') {
        sendTouch('lob');
      }
    };
    const onKeyUp = (e: KeyboardEvent) => {
      keys.delete(e.code);
    };
    const timer = setInterval(() => {
      let dx = 0;
      let dy = 0;
      if (keys.has('ArrowLeft') || keys.has('KeyA')) dx -= 1;
      if (keys.has('ArrowRight') || keys.has('KeyD')) dx += 1;
      if (keys.has('ArrowUp') || keys.has('KeyW')) dy -= 1;
      if (keys.has('ArrowDown') || keys.has('KeyS')) dy += 1;
      if (dx !== 0 || dy !== 0) {
        kx = Math.max(-1, Math.min(1, kx + dx * 0.08));
        ky = Math.max(-1, Math.min(1, ky + dy * 0.08));
        socketClient.getSocket()?.volatile.emit(SOCKET_EVENTS.CTRL_TOUCH, {
          t: socketClient.getSyncedTime(),
          action: 'move',
          x: kx,
          y: ky,
        } satisfies Touch);
      }
    }, 33);

    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    return () => {
      clearInterval(timer);
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
    };
  }, [room, curveVal]);

  const requestMotionPermission = async () => {
    soundEngine.unlock();
    try {
      const DME = window.DeviceMotionEvent as unknown as {
        requestPermission?: () => Promise<'granted' | 'denied'>;
      };
      const DOE = window.DeviceOrientationEvent as unknown as {
        requestPermission?: () => Promise<'granted' | 'denied'>;
      };
      if (typeof DME?.requestPermission === 'function') {
        const res = await DME.requestPermission();
        if (res !== 'granted') {
          setMotionAvailable(false);
          return false;
        }
      }
      if (typeof DOE?.requestPermission === 'function') {
        await DOE.requestPermission().catch(() => {});
      }
      setMotionGranted(true);
      setMotionAvailable(true);
      return true;
    } catch {
      setMotionAvailable(false);
      return false;
    }
  };

  const startCalibration = async () => {
    const ok = motionGranted || (await requestMotionPermission());
    if (!ok) {
      // Fallback: mark calibrated with neutral zero pose so touch-only phones can ready up
      const zero = { beta: 0, gamma: 0, alpha: 0 };
      processorRef.current.setNeutral(zero);
      setCalibrated(true);
      socketClient.getSocket()?.emit(SOCKET_EVENTS.CTRL_CALIBRATE, zero);
      return;
    }
    const syncedNow = socketClient.getSyncedTime();
    processorRef.current.startCalibration(syncedNow);
    setCalibrating(true);
    setCalibrated(false);
    setCalProgress(0);

    // Safety fallback if browser blocks devicemotion events on desktop/insecure HTTP
    setTimeout(() => {
      if (!processorRef.current.getNeutral()) {
        const pose = { ...latestOrientationRef.current };
        processorRef.current.setNeutral(pose);
        setCalibrating(false);
        setCalibrated(true);
        socketClient.getSocket()?.emit(SOCKET_EVENTS.CTRL_CALIBRATE, pose);
      }
    }, MOTION.CALIBRATION_HOLD_MS + 450);
  };

  const handleJoin = async (e: React.FormEvent) => {
    e.preventDefault();
    soundEngine.unlock();
    const cleanCode = code.trim().toUpperCase();
    const cleanName = name.trim() || 'Player';
    if (cleanCode.length !== 4) {
      setError('Enter the 4-letter room code.');
      return;
    }
    setError(null);
    setJoining(true);

    // Try requesting motion permission right on user tap (iOS Safari requirement)
    await requestMotionPermission();

    if (!socketClient.hasExplicitServerConfig()) {
      setJoining(false);
      setError('No multiplayer server is configured (VITE_SERVER_URL is not set on Vercel).');
      return;
    }

    const socket = socketClient.connect();
    const saved = socketClient.loadSession(cleanCode);
    let settled = false;
    const timeoutId = setTimeout(() => {
      if (settled) return;
      settled = true;
      setJoining(false);
      setError('Cannot reach room server. Check your connection or VITE_SERVER_URL.');
    }, 25000);

    socket.emit(
      SOCKET_EVENTS.ROOM_JOIN,
      {
        code: cleanCode,
        token: saved?.token,
        name: cleanName,
      },
      (res: RoomJoinAck) => {
        if (settled) return;
        settled = true;
        clearTimeout(timeoutId);
        setJoining(false);
        if (!res.ok || !res.room || !res.token) {
          setError(res.error || 'Could not join room.');
          return;
        }
        setCode(res.room.code);
        setRoom(res.room);
        setMyToken(res.token);
        setMySeat(res.seat ?? 0);
        socketClient.saveSession(res.room.code, res.token, cleanName);
        startCalibration();
      }
    );
  };

  const spawnRipple = (x: number, y: number) => {
    const id = Date.now() + Math.random();
    setRipples((prev) => [...prev.slice(-4), { id, x, y }]);
    setTimeout(() => {
      setRipples((prev) => prev.filter((r) => r.id !== id));
    }, 580);
  };

  const sendTouch = (action: Touch['action'], extra?: Partial<Touch>) => {
    soundEngine.unlock();
    soundEngine.vibrate(20);
    setSwingFlash(true);
    setTimeout(() => setSwingFlash(false), 140);
    spawnRipple(50, 50);
    socketClient.getSocket()?.emit(SOCKET_EVENTS.CTRL_TOUCH, {
      t: socketClient.getSyncedTime(),
      action,
      ...extra,
    } satisfies Touch);
  };

  const handlePadPointer = (e: React.PointerEvent<HTMLDivElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const px = ((e.clientX - rect.left) / rect.width) * 100;
    const py = ((e.clientY - rect.top) / rect.height) * 100;
    if (e.type === 'pointerdown') {
      spawnRipple(px, py);
    }
    const nx = (px / 100) * 2 - 1;
    const ny = (py / 100) * 2 - 1;
    socketClient.getSocket()?.emit(SOCKET_EVENTS.CTRL_TOUCH, {
      t: socketClient.getSyncedTime(),
      action: 'move',
      x: Math.max(-1, Math.min(1, nx)),
      y: Math.max(-1, Math.min(1, ny)),
    } satisfies Touch);
  };

  const handleLeave = () => {
    socketClient.getSocket()?.emit(SOCKET_EVENTS.ROOM_LEAVE);
    setRoom(null);
    setMyToken(null);
    onExitHome();
  };

  if (closedReason) {
    return (
      <div className="controller-shell" style={{ justifyContent: 'center' }}>
        <div className="glass-panel neon-edge-magenta" style={{ padding: 24, textAlign: 'center' }}>
          <h2 className="display-font" style={{ marginTop: 0 }}>Room Ended</h2>
          <p style={{ color: 'var(--muted)' }}>{closedReason}</p>
          <button className="btn btn-primary btn-lg" style={{ width: '100%' }} onClick={onExitHome}>
            Back to Home
          </button>
        </div>
      </div>
    );
  }

  if (!room) {
    return (
      <div className="controller-shell" style={{ justifyContent: 'center', position: 'relative' }}>
        <MenuBackdrop />
        <div className="glass-panel neon-edge-cyan panel-enter" style={{ padding: 24, position: 'relative', zIndex: 2 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 14 }}>
            <span className="display-font" style={{ fontSize: '1.25rem', color: 'var(--cyan)' }}>
              LUMEN PLAY
            </span>
            <button className="btn" onClick={onExitHome} style={{ padding: '8px 12px', fontSize: '0.9rem' }}>
              Home
            </button>
          </div>

          <h2 className="display-font" style={{ margin: '0 0 8px' }}>Join Room</h2>
          <p style={{ color: 'var(--muted)', margin: '0 0 18px', fontSize: '0.95rem' }}>
            Your phone becomes the controller. No app needed.
          </p>

          {inAppBrowser && (
            <div
              className="pill pill-warn"
              style={{ width: '100%', borderRadius: 12, padding: '10px 12px', marginBottom: 14, display: 'block' }}
            >
              For motion sensors, tap the menu and choose <strong>Open in Browser</strong> (Safari or Chrome).
            </div>
          )}

          <form onSubmit={handleJoin} style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
            <label style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
              <span style={{ fontWeight: 600 }}>4-Letter Code</span>
              <input
                className="input-field display-font"
                value={code}
                onChange={(e) => setCode(e.target.value.toUpperCase().slice(0, 4))}
                placeholder="ABCD"
                maxLength={4}
                autoCapitalize="characters"
                style={{ fontSize: '1.5rem', textAlign: 'center', letterSpacing: '0.25em' }}
              />
            </label>

            <label style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
              <span style={{ fontWeight: 600 }}>Your Name</span>
              <input
                className="input-field"
                value={name}
                onChange={(e) => setName(e.target.value.slice(0, 20))}
                placeholder="Alex"
                maxLength={20}
              />
            </label>

            {error && (
              <div style={{ color: 'var(--red)', fontWeight: 600 }}>{error}</div>
            )}

            <button
              type="submit"
              className="btn btn-primary btn-lg"
              disabled={joining}
              style={{ width: '100%', marginTop: 4 }}
            >
              {joining ? 'Joining...' : 'Join Game'}
            </button>
          </form>

          <p style={{ color: 'var(--muted)', fontSize: '0.84rem', marginTop: 16, lineHeight: 1.45 }}>
            Tip: Hold your phone firmly or use a wrist strap while swinging. Only your display name and
            temporary session token are stored.
          </p>
        </div>
      </div>
    );
  }

  const me = room.players.find((p) => p.token === myToken);
  const gameMeta = GAME_META[room.game];
  const isMyTurnInBowling =
    room.game !== 'bowling' || score?.turnSeat === undefined || score.turnSeat === mySeat;

  return (
    <div className="controller-shell">
      {/* Header status */}
      <div
        className="glass-panel"
        style={{
          padding: '12px 16px',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: 10,
        }}
      >
        <div>
          <div className="display-font" style={{ fontSize: '1rem', color: 'var(--cyan)' }}>
            {gameMeta.title} · {room.code}
          </div>
          <div style={{ fontSize: '0.9rem', color: 'var(--muted)' }}>
            {me?.name || name || 'Player'} ({me?.side === 'far' ? 'Magenta' : 'Cyan'})
          </div>
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          {room.mode === 'online' && (
            <span className={`pill ${sync.pingMs > PING_WARNING_MS ? 'pill-warn' : 'pill-good'}`}>
              {sync.pingMs} ms
            </span>
          )}
          <button
            className="btn"
            onClick={handleLeave}
            style={{ padding: '8px 12px', fontSize: '0.88rem' }}
          >
            Leave
          </button>
        </div>
      </div>

      {/* Lobby / Calibration phase */}
      {room.status === 'lobby' && (
        <div className="glass-panel neon-edge-cyan panel-enter" style={{ padding: 20, display: 'flex', flexDirection: 'column', gap: 14 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 14 }}>
            <svg width="58" height="58" viewBox="0 0 64 64" style={{ flexShrink: 0 }}>
              <circle cx="32" cy="32" r="26" fill="none" stroke="rgba(255,255,255,0.12)" strokeWidth="5" />
              <circle
                cx="32"
                cy="32"
                r="26"
                fill="none"
                stroke={calibrated ? '#22f59e' : '#00f0ff'}
                strokeWidth="5"
                strokeLinecap="round"
                strokeDasharray={163.36}
                strokeDashoffset={163.36 * (1 - (calibrated ? 1 : calibrating ? calProgress : 0))}
                transform="rotate(-90 32 32)"
                style={{ transition: 'stroke-dashoffset 0.12s linear' }}
              />
              <text x="32" y="37" textAnchor="middle" fill="#f3f7ff" fontSize="13" fontWeight="700">
                {calibrated ? 'OK' : calibrating ? `${Math.round(calProgress * 100)}%` : '0%'}
              </text>
            </svg>
            <div>
              <h3 className="display-font" style={{ margin: 0 }}>
                {calibrating
                  ? 'Hold still for 1s...'
                  : calibrated
                  ? 'Calibrated & Ready!'
                  : 'Calibration Needed'}
              </h3>
              <p style={{ margin: '4px 0 0', color: 'var(--muted)', fontSize: '0.92rem' }}>
                Hold your phone comfortably pointed toward the screen as your neutral pose.
              </p>
            </div>
          </div>

          {!motionAvailable && (
            <div className="pill pill-warn" style={{ borderRadius: 12, padding: 10 }}>
              Motion sensors unavailable on this browser — touch controls are enabled!
            </div>
          )}

          <div style={{ display: 'flex', gap: 10 }}>
            <button className="btn" onClick={startCalibration} style={{ flex: 1 }}>
              Recalibrate
            </button>
            <button
              className={`btn btn-lg ${me?.ready ? 'btn-magenta' : 'btn-primary'}`}
              style={{ flex: 1.4 }}
              onClick={() => socketClient.getSocket()?.emit(SOCKET_EVENTS.CTRL_READY, !me?.ready)}
            >
              {me?.ready ? 'Ready ✓' : 'Tap Ready'}
            </button>
          </div>
        </div>
      )}

      {/* Active score strip */}
      {score && (
        <div className="glass-panel" style={{ padding: '10px 16px', textAlign: 'center' }}>
          <div className="display-font" style={{ fontSize: '1.3rem' }}>
            {score.points.join('  —  ')}
          </div>
          {score.statusText && (
            <div style={{ fontSize: '0.9rem', color: 'var(--cyan)', marginTop: 4 }}>
              {score.statusText}
            </div>
          )}
        </div>
      )}

      {/* Main motion & touch area */}
      <div
        className={`swing-zone ${swingFlash ? 'active' : ''}`}
        style={{ position: 'relative', overflow: 'hidden' }}
        onPointerDown={handlePadPointer}
        onPointerMove={(e) => {
          if (e.buttons > 0 || e.pointerType === 'touch') {
            handlePadPointer(e);
          }
        }}
      >
        {ripples.map((rp) => (
          <span
            key={rp.id}
            className="swing-ripple"
            style={{
              left: `calc(${rp.x}% - 45px)`,
              top: `calc(${rp.y}% - 45px)`,
            }}
          />
        ))}
        <div className="display-font" style={{ fontSize: '1.25rem', color: 'var(--cyan)', position: 'relative', zIndex: 1 }}>
          {room.game === 'table-tennis' && 'SWING ZONE & FOOTWORK PAD'}
          {room.game === 'air-hockey' && 'SLIDE TO MOVE · PUSH TO STRIKE'}
          {room.game === 'bowling' &&
            (isMyTurnInBowling ? 'YOUR TURN · FLICK TO THROW' : 'WAIT FOR YOUR TURN')}
        </div>
        <div style={{ color: 'var(--muted)', fontSize: '0.95rem' }}>
          {gameMeta.controlsHint}
          <br />
          Drag anywhere here to move position, or use buttons below.
        </div>
      </div>

      {/* Game-specific touch fallback buttons */}
      {room.game === 'table-tennis' && (
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 10 }}>
          <button className="btn btn-cyan btn-lg" onClick={() => sendTouch('forehand')}>
            Forehand
          </button>
          <button className="btn btn-magenta btn-lg" onClick={() => sendTouch('backhand')}>
            Backhand
          </button>
          <button className="btn btn-lg" onClick={() => sendTouch('lob')}>
            Lob
          </button>
        </div>
      )}

      {room.game === 'air-hockey' && (
        <button className="btn btn-primary btn-lg" onClick={() => sendTouch('strike')}>
          STRIKE PUCK
        </button>
      )}

      {room.game === 'bowling' && (
        <div className="glass-panel" style={{ padding: 14, display: 'flex', flexDirection: 'column', gap: 10 }}>
          <label style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12 }}>
            <span>Curve / Hook</span>
            <input
              type="range"
              min={-8}
              max={8}
              step={0.5}
              value={curveVal}
              onChange={(e) => setCurveVal(Number(e.target.value))}
              style={{ flex: 1 }}
            />
            <span style={{ minWidth: 36, textAlign: 'right' }}>{curveVal}</span>
          </label>
          <button
            className="btn btn-primary btn-lg"
            disabled={!isMyTurnInBowling}
            onClick={() => sendTouch('throw', { power: 900, curve: curveVal })}
          >
            THROW BALL
          </button>
        </div>
      )}

      {/* Footer recalibrate */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
        <button className="btn" onClick={startCalibration} style={{ fontSize: '0.9rem', padding: '10px 14px' }}>
          Recalibrate
        </button>
        <span style={{ color: 'var(--muted)', fontSize: '0.85rem' }}>
          {motionGranted ? 'Motion active (30 Hz)' : 'Touch mode'}
        </span>
      </div>
    </div>
  );
};
