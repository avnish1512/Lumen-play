import React, { useEffect, useMemo, useRef, useState } from 'react';
import { GAME_META, PING_WARNING_MS } from '../../shared/constants.js';
import { SOCKET_EVENTS } from '../../shared/events.js';
import type { LumenGame } from '../../shared/gameInterface.js';
import type {
  Difficulty,
  GameId,
  Mode,
  MotionFrame,
  Player,
  Room,
  RoomCreateAck,
  Score,
  Swing,
  Touch,
} from '../../shared/types.js';
import { createGameInstance } from '../games/registry.js';
import { soundEngine } from '../shared/audio.js';
import { loadSettings, saveSettings, type AppSettings } from '../shared/settings.js';
import { socketClient, type ClockSyncState } from '../shared/socketClient.js';
import { GameCanvas } from './GameCanvas.js';
import { GameCardVisual, InteractiveTiltCard } from './GameCardVisual.js';
import { MenuBackdrop } from './MenuBackdrop.js';
import { QrCodeBox } from './QrCodeBox.js';

type Screen = 'home' | 'game-picker' | 'solo-setup' | 'lobby' | 'playing';

interface DisplayAppProps {
  onOpenJoin: () => void;
}

export const DisplayApp: React.FC<DisplayAppProps> = ({ onOpenJoin }) => {
  const [settings, setSettings] = useState<AppSettings>(() => {
    const s = loadSettings();
    soundEngine.soundEnabled = s.soundEnabled;
    soundEngine.vibrationEnabled = s.vibrationEnabled;
    return s;
  });
  const [showSettings, setShowSettings] = useState(false);

  const [screen, setScreen] = useState<Screen>('home');
  const [mode, setMode] = useState<Mode>('solo');
  const [selectedGame, setSelectedGame] = useState<GameId>('table-tennis');
  const [difficulty, setDifficulty] = useState<Difficulty>(settings.defaultDifficulty);
  const [soloController, setSoloController] = useState<'local' | 'phone'>('local');
  const [hostName, setHostName] = useState('Host');

  const [room, setRoom] = useState<Room | null>(null);
  const [roomError, setRoomError] = useState<string | null>(null);
  const [creatingRoom, setCreatingRoom] = useState(false);
  const [copiedLink, setCopiedLink] = useState(false);
  const [sync, setSync] = useState<ClockSyncState>({ pingMs: 0, clockOffsetMs: 0 });

  const [activeGame, setActiveGame] = useState<LumenGame | null>(null);
  const [score, setScore] = useState<Score | null>(null);
  const [callout, setCallout] = useState<{ id: number; text: string } | null>(null);
  const activeGameRef = useRef<LumenGame | null>(null);
  const roomRef = useRef<Room | null>(null);
  const prevPointsRef = useRef<number[]>([]);
  roomRef.current = room;

  const updateSettings = (patch: Partial<AppSettings>) => {
    const next = { ...settings, ...patch };
    setSettings(next);
    saveSettings(next);
    soundEngine.soundEnabled = next.soundEnabled;
    soundEngine.vibrationEnabled = next.vibrationEnabled;
    if (patch.defaultDifficulty) {
      setDifficulty(patch.defaultDifficulty);
    }
  };

  // Socket subscriptions when in networked room (couch, online, or solo-phone)
  useEffect(() => {
    const socket = socketClient.connect();
    const unsubSync = socketClient.onSyncUpdate(setSync);

    const onRoomState = (nextRoom: Room) => {
      setRoom(nextRoom);
      if (nextRoom.status === 'ended' && nextRoom.pauseReason && activeGameRef.current) {
        // Host disconnect timeout ended the match
      }
    };

    const resolvePlayer = (payload: { token: string; seat: number }): Player | undefined => {
      const currentRoom = roomRef.current;
      if (!currentRoom) return undefined;
      return (
        currentRoom.players.find((p) => p.token === payload.token) ??
        currentRoom.players.find((p) => p.seat === payload.seat)
      );
    };

    const onMotion = (payload: { token: string; seat: number; frame: MotionFrame }) => {
      const player = resolvePlayer(payload);
      if (player && activeGameRef.current) {
        activeGameRef.current.onMotion(player, payload.frame);
      }
    };

    const onSwing = (payload: { token: string; seat: number; swing: Swing }) => {
      const player = resolvePlayer(payload);
      if (player && activeGameRef.current) {
        activeGameRef.current.onSwing(player, payload.swing);
      }
    };

    const onTouch = (payload: { token: string; seat: number; touch: Touch }) => {
      const player = resolvePlayer(payload);
      if (player && activeGameRef.current) {
        activeGameRef.current.onTouch(player, payload.touch);
      }
    };

    socket.on(SOCKET_EVENTS.ROOM_STATE, onRoomState);
    socket.on(SOCKET_EVENTS.CTRL_MOTION, onMotion);
    socket.on(SOCKET_EVENTS.CTRL_SWING, onSwing);
    socket.on(SOCKET_EVENTS.CTRL_TOUCH, onTouch);

    return () => {
      unsubSync();
      socket.off(SOCKET_EVENTS.ROOM_STATE, onRoomState);
      socket.off(SOCKET_EVENTS.CTRL_MOTION, onMotion);
      socket.off(SOCKET_EVENTS.CTRL_SWING, onSwing);
      socket.off(SOCKET_EVENTS.CTRL_TOUCH, onTouch);
    };
  }, []);

  const joinUrl = useMemo(() => {
    if (!room) return '';
    const origin = typeof window !== 'undefined' ? window.location.origin : '';
    const base = `${origin}/j/${room.code}`;
    const customServer = socketClient.getServerUrl();
    if (customServer && !import.meta.env.VITE_SERVER_URL) {
      return `${base}?server=${encodeURIComponent(customServer)}`;
    }
    return base;
  }, [room]);

  const chooseMode = (nextMode: Mode) => {
    soundEngine.unlock();
    setMode(nextMode);
    setRoomError(null);
    setScreen('game-picker');
  };

  const chooseGame = (gameId: GameId) => {
    soundEngine.unlock();
    setSelectedGame(gameId);
    if (mode === 'solo') {
      setScreen('solo-setup');
    } else {
      createNetworkRoom(mode, gameId);
    }
  };

  const createNetworkRoom = (roomMode: Mode, gameId: GameId, diff = difficulty) => {
    setRoomError(null);
    if (!socketClient.hasExplicitServerConfig()) {
      setRoomError(
        'No multiplayer server is configured for this Vercel site yet. Deploy the Socket.IO server (e.g. on Render using render.yaml) and set VITE_SERVER_URL in Vercel—or paste the server URL in Settings.'
      );
      return;
    }

    setCreatingRoom(true);
    const socket = socketClient.connect();
    let settled = false;
    const timeoutId = setTimeout(() => {
      if (settled) return;
      settled = true;
      setCreatingRoom(false);
      setRoomError(
        'Cannot reach multiplayer server. Verify your Socket.IO server is running and VITE_SERVER_URL (or Settings → Server URL) is correct.'
      );
    }, 25000);

    socket.emit(
      SOCKET_EVENTS.ROOM_CREATE,
      {
        mode: roomMode,
        game: gameId,
        difficulty: diff,
        hostName: hostName.trim() || 'Host',
        hostPlays: roomMode === 'online',
      },
      (res: RoomCreateAck) => {
        if (settled) return;
        settled = true;
        clearTimeout(timeoutId);
        setCreatingRoom(false);
        if (!res.ok || !res.room) {
          setRoomError(res.error || 'Could not create room.');
          return;
        }
        setRoom(res.room);
        setScreen('lobby');
      }
    );
  };

  const launchMatch = (targetRoom: Room) => {
    soundEngine.unlock();
    const game = createGameInstance(targetRoom.game);
    const callbacks = {
      onScore: (nextScore: Score) => {
        const prev = prevPointsRef.current;
        const changed =
          prev.length > 0 &&
          (nextScore.points[0] !== prev[0] || nextScore.points[1] !== prev[1]);
        prevPointsRef.current = [...nextScore.points];

        if (changed) {
          let label = targetRoom.game === 'air-hockey' ? 'GOAL!' : 'POINT!';
          if (nextScore.statusText?.includes('STRIKE')) label = 'STRIKE!';
          else if (nextScore.deuce) label = 'DEUCE!';
          if (nextScore.winner === null || nextScore.winner === undefined) {
            setCallout({ id: Date.now(), text: label });
            setTimeout(() => setCallout(null), 1150);
          }
        }

        setScore(nextScore);
        if (targetRoom.code !== 'LOCAL') {
          socketClient.getSocket()?.emit(SOCKET_EVENTS.MATCH_SCORE, nextScore);
        }
      },
      onAudio: (ev: Parameters<typeof soundEngine.play>[0]) => soundEngine.play(ev),
      onVibrate: (pat: number | number[]) => soundEngine.vibrate(pat),
    };
    game.init(targetRoom, callbacks);
    activeGameRef.current = game;
    setActiveGame(game);
    setScore(game.getScore());
    setScreen('playing');

    if (targetRoom.code !== 'LOCAL') {
      socketClient.getSocket()?.emit(SOCKET_EVENTS.MATCH_START, {
        code: targetRoom.code,
        difficulty: targetRoom.difficulty ?? difficulty,
      });
    }
  };

  const startSoloLocal = () => {
    const localRoom: Room = {
      code: 'LOCAL',
      mode: 'solo',
      game: selectedGame,
      status: 'playing',
      hostId: 'local-host',
      difficulty,
      lastActivity: Date.now(),
      players: [
        {
          token: 'local-p1',
          name: 'You',
          side: 'near',
          seat: 0,
          connected: true,
          ready: true,
          isHost: true,
          neutral: null,
        },
      ],
    };
    setRoom(localRoom);
    launchMatch(localRoom);
  };

  const handleRematch = () => {
    if (!activeGame) return;
    activeGame.reset(difficulty);
    const nextScore = activeGame.getScore();
    setScore(nextScore);
    if (room && room.code !== 'LOCAL') {
      socketClient.getSocket()?.emit(SOCKET_EVENTS.MATCH_REMATCH);
      socketClient.getSocket()?.emit(SOCKET_EVENTS.MATCH_SCORE, nextScore);
    }
  };

  const goHome = () => {
    if (room && room.code !== 'LOCAL') {
      socketClient.getSocket()?.emit(SOCKET_EVENTS.ROOM_LEAVE);
    }
    activeGameRef.current = null;
    setActiveGame(null);
    setRoom(null);
    setScore(null);
    setScreen('home');
  };

  const copyInviteLink = async () => {
    if (!joinUrl) return;
    try {
      await navigator.clipboard.writeText(joinUrl);
      setCopiedLink(true);
      setTimeout(() => setCopiedLink(false), 1800);
    } catch {
      // Clipboard fallback ignored
    }
  };

  // Active Match Screen
  if (screen === 'playing' && activeGame && room) {
    const isPausedByDisconnect = room.status === 'paused';
    const isOnline = room.mode === 'online';
    const allowLocal = room.mode === 'solo' || room.mode === 'online';
    const isEnded = activeGame.isOver() || room.status === 'ended';

    return (
      <div className="game-viewport">
        <GameCanvas
          game={activeGame}
          gameId={room.game}
          paused={isPausedByDisconnect}
          allowLocalInput={allowLocal && soloController !== 'phone'}
        />

        {/* Top-left quick exit */}
        <div className="top-bar">
          <button className="btn" onClick={goHome} style={{ padding: '8px 14px', fontSize: '0.9rem' }}>
            ← Home
          </button>

          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            {isOnline && (
              <span className={`pill ${sync.pingMs > PING_WARNING_MS ? 'pill-warn' : 'pill-good'}`}>
                Ping: {sync.pingMs} ms {sync.pingMs > PING_WARNING_MS ? '· High latency' : ''}
              </span>
            )}
            <button
              className="btn"
              onClick={() => setShowSettings(true)}
              style={{ padding: '8px 14px', fontSize: '0.9rem' }}
            >
              Settings
            </button>
          </div>
        </div>

        {/* Scoreboard HUD */}
        {score && room.game !== 'bowling' && (
          <div className="glass-panel neon-edge-cyan hud-scoreboard panel-enter">
            <div style={{ textAlign: 'right' }}>
              <div style={{ fontSize: '0.78rem', color: 'var(--cyan)', fontWeight: 700 }}>
                {room.players.find((p) => p.side === 'near')?.name ?? 'Player 1'}
                {score.server === 'near' ? ' ●' : ''}
              </div>
              <div key={`p0-${score.points[0]}`} className="hud-score-num score-pop" style={{ color: 'var(--cyan)' }}>
                {score.points[0] ?? 0}
              </div>
            </div>
            <div style={{ color: 'var(--muted)', fontWeight: 700 }}>
              {score.deuce ? 'DEUCE' : 'VS'}
            </div>
            <div style={{ textAlign: 'left' }}>
              <div style={{ fontSize: '0.78rem', color: 'var(--magenta)', fontWeight: 700 }}>
                {score.server === 'far' ? '● ' : ''}
                {room.players.find((p) => p.side === 'far')?.name ??
                  (room.mode === 'solo' ? `Bot (${difficulty})` : 'Player 2')}
              </div>
              <div key={`p1-${score.points[1]}`} className="hud-score-num score-pop" style={{ color: 'var(--magenta)' }}>
                {score.points[1] ?? 0}
              </div>
            </div>
          </div>
        )}

        {callout && !isEnded && (
          <div key={callout.id} className="hud-callout">
            {callout.text}
          </div>
        )}

        {/* Bowling Frame Scoreboard */}
        {score && room.game === 'bowling' && score.bowlingCards && (
          <div
            className="glass-panel neon-edge-cyan"
            style={{
              position: 'fixed',
              top: 66,
              left: '50%',
              transform: 'translateX(-50%)',
              zIndex: 15,
              padding: '10px 14px',
              width: 'min(92vw, 760px)',
              overflowX: 'auto',
            }}
          >
            <table className="bowling-card-table">
              <thead>
                <tr>
                  <th style={{ textAlign: 'left' }}>Player</th>
                  {Array.from({ length: 10 }, (_, i) => (
                    <th key={i}>{i + 1}</th>
                  ))}
                  <th>Total</th>
                </tr>
              </thead>
              <tbody>
                {score.bowlingCards.map((card) => (
                  <tr
                    key={card.seat}
                    style={{
                      background:
                        score.turnSeat === card.seat ? 'rgba(0, 240, 255, 0.14)' : 'transparent',
                    }}
                  >
                    <td style={{ textAlign: 'left', fontWeight: 700 }}>{card.name}</td>
                    {card.frames.map((fr, idx) => (
                      <td key={idx}>
                        <div style={{ fontSize: '0.7rem', color: 'var(--muted)' }}>
                          {fr.rolls
                            .map((r, ri) =>
                              r === 10 ? 'X' : ri === 1 && fr.isSpare ? '/' : String(r)
                            )
                            .join(' ')}
                        </div>
                        <div style={{ fontWeight: 700 }}>{fr.cumulative ?? ''}</div>
                      </td>
                    ))}
                    <td style={{ fontWeight: 800, color: 'var(--cyan)' }}>{card.total}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {/* Status footer */}
        {score?.statusText && (
          <div className="glass-panel hud-footer">
            {score.statusText}
            {allowLocal && soloController === 'local'
              ? ' · Move mouse / WASD · Click or Space to hit'
              : ''}
          </div>
        )}

        {/* Pause / Host disconnect overlay */}
        {isPausedByDisconnect && (
          <div
            style={{
              position: 'fixed',
              inset: 0,
              background: 'rgba(6,8,18,0.72)',
              display: 'grid',
              placeItems: 'center',
              zIndex: 30,
            }}
          >
            <div className="glass-panel neon-edge-magenta" style={{ padding: 28, textAlign: 'center', maxWidth: 420 }}>
              <h2 className="display-font" style={{ marginTop: 0 }}>Match Paused</h2>
              <p style={{ color: 'var(--muted)' }}>{room.pauseReason}</p>
            </div>
          </div>
        )}

        {/* Result overlay */}
        {isEnded && (
          <div
            style={{
              position: 'fixed',
              inset: 0,
              background: 'rgba(6,8,18,0.72)',
              display: 'grid',
              placeItems: 'center',
              zIndex: 35,
              padding: 20,
            }}
          >
            <div
              className="glass-panel neon-edge-cyan"
              style={{ padding: 32, textAlign: 'center', width: 'min(92vw, 460px)' }}
            >
              <div className="pill pill-good" style={{ marginBottom: 12 }}>Match Complete</div>
              <h1 className="display-font" style={{ margin: '0 0 8px', fontSize: '2rem' }}>
                {score?.winnerName ? `${score.winnerName} Wins!` : 'Game Over'}
              </h1>
              {score && (
                <p style={{ color: 'var(--cyan)', fontSize: '1.3rem', fontWeight: 700, margin: '8px 0 22px' }}>
                  Final Score: {score.points.join(' — ')}
                </p>
              )}
              <div style={{ display: 'flex', gap: 12 }}>
                <button className="btn btn-primary btn-lg" style={{ flex: 1 }} onClick={handleRematch}>
                  Rematch
                </button>
                <button className="btn btn-lg" style={{ flex: 1 }} onClick={goHome}>
                  Home
                </button>
              </div>
            </div>
          </div>
        )}

        {showSettings && (
          <SettingsModal
            settings={settings}
            onChange={updateSettings}
            onClose={() => setShowSettings(false)}
          />
        )}
      </div>
    );
  }

  return (
    <div className="app-shell">
      <MenuBackdrop />

      <div className="top-bar">
        <button className="brand-mark" onClick={goHome}>
          <span className="brand-dot" />
          <span>LUMEN PLAY</span>
        </button>
        <button className="btn" onClick={() => setShowSettings(true)} style={{ padding: '8px 14px' }}>
          Settings
        </button>
      </div>

      {/* HOME SCREEN */}
      {screen === 'home' && (
        <div
          key="screen-home"
          className="panel-enter"
          style={{
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            gap: 28,
            width: '100%',
            position: 'relative',
            zIndex: 2,
          }}
        >
          <div style={{ textAlign: 'center', maxWidth: 640 }}>
            <h1
              className="display-font hero-title-animated"
              style={{
                fontSize: 'clamp(2.4rem, 5.5vw, 4rem)',
                margin: '0 0 10px',
              }}
            >
              LUMEN PLAY
            </h1>
            <p style={{ color: 'var(--muted)', fontSize: '1.08rem', margin: 0 }}>
              Turn your TV or laptop into an arcade, and your phone into the controller.
            </p>
          </div>

          {/* Exact 3 mode buttons in exact order per FR-01 */}
          <div className="mode-grid">
            <InteractiveTiltCard
              accent="cyan"
              delayIndex={0}
              className="glass-panel neon-edge-cyan mode-card"
              onClick={() => chooseMode('solo')}
            >
              <span className="pill" style={{ color: 'var(--cyan)', borderColor: 'var(--border-cyan)' }}>
                1 Player
              </span>
              <span className="mode-title">Solo against a bot</span>
              <span className="mode-desc">
                Challenge Easy, Medium, or Hard bots using keyboard, mouse, or your phone.
              </span>
            </InteractiveTiltCard>

            <InteractiveTiltCard
              accent="magenta"
              delayIndex={1}
              className="glass-panel neon-edge-magenta mode-card"
              onClick={() => chooseMode('online')}
            >
              <span className="pill" style={{ color: 'var(--magenta)', borderColor: 'var(--border-magenta)' }}>
                Remote
              </span>
              <span className="mode-title">Online with friends</span>
              <span className="mode-desc">
                Create a room, share the invite link or 4-letter code, and play from anywhere.
              </span>
            </InteractiveTiltCard>

            <InteractiveTiltCard
              accent="violet"
              delayIndex={2}
              className="glass-panel neon-edge-cyan mode-card"
              onClick={() => chooseMode('couch')}
            >
              <span className="pill" style={{ color: 'var(--violet)', borderColor: 'rgba(123,97,255,0.45)' }}>
                Living Room
              </span>
              <span className="mode-title">Couch Play on your TV</span>
              <span className="mode-desc">
                Put the game on the big screen and scan the QR code with up to 4 phones.
              </span>
            </InteractiveTiltCard>
          </div>

          <button
            className="btn"
            onClick={onOpenJoin}
            style={{
              background: 'transparent',
              borderColor: 'transparent',
              color: 'var(--cyan)',
              textDecoration: 'underline',
              fontSize: '1rem',
            }}
          >
            Join with code
          </button>
        </div>
      )}

      {/* GAME PICKER */}
      {screen === 'game-picker' && (
        <div
          key="screen-picker"
          className="panel-enter"
          style={{
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            gap: 22,
            width: '100%',
            position: 'relative',
            zIndex: 2,
          }}
        >
          <div style={{ textAlign: 'center' }}>
            <div className="pill" style={{ marginBottom: 8 }}>
              {mode === 'solo'
                ? 'Solo against a bot'
                : mode === 'online'
                ? 'Online with friends'
                : 'Couch Play on your TV'}
            </div>
            <h2 className="display-font" style={{ margin: 0, fontSize: '2rem' }}>Choose a Game</h2>
          </div>

          <div className="game-grid">
            {(['table-tennis', 'air-hockey', 'bowling'] as GameId[]).map((gid, idx) => {
              const meta = GAME_META[gid];
              const accent =
                gid === 'air-hockey' ? 'magenta' : gid === 'bowling' ? 'violet' : 'cyan';
              return (
                <InteractiveTiltCard
                  key={gid}
                  accent={accent}
                  delayIndex={idx}
                  className="glass-panel game-card"
                  style={{ borderColor: `${meta.accentColor}55` }}
                  onClick={() => chooseGame(gid)}
                >
                  <GameCardVisual gameId={gid} />
                  <span className="pill" style={{ color: meta.accentColor, borderColor: `${meta.accentColor}66` }}>
                    {meta.scoreLabel}
                  </span>
                  <span className="display-font" style={{ fontSize: '1.35rem', fontWeight: 700 }}>
                    {meta.title}
                  </span>
                  <span style={{ color: 'var(--muted)', fontSize: '0.94rem' }}>{meta.subtitle}</span>
                  <span style={{ color: 'var(--text)', fontSize: '0.86rem', opacity: 0.85, marginTop: 'auto' }}>
                    {meta.controlsHint}
                  </span>
                </InteractiveTiltCard>
              );
            })}
          </div>

          {creatingRoom && (
            <div style={{ color: 'var(--cyan)', fontWeight: 600 }}>
              Connecting to multiplayer server...
            </div>
          )}

          {roomError && (
            <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 10, maxWidth: 560, textAlign: 'center' }}>
              <div style={{ color: 'var(--red)', fontWeight: 600 }}>{roomError}</div>
              <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', justifyContent: 'center' }}>
                <button className="btn btn-cyan" onClick={() => setShowSettings(true)}>
                  Set Server URL
                </button>
                <button className="btn" onClick={() => chooseMode('solo')}>
                  Play Solo Offline
                </button>
              </div>
            </div>
          )}

          <button className="btn" onClick={() => setScreen('home')}>
            ← Back to Modes
          </button>
        </div>
      )}

      {/* SOLO SETUP */}
      {screen === 'solo-setup' && (
        <div
          key="screen-solo"
          className="glass-panel neon-edge-cyan panel-enter"
          style={{ padding: 28, width: 'min(92vw, 520px)', position: 'relative', zIndex: 2 }}
        >
          <h2 className="display-font" style={{ marginTop: 0 }}>
            {GAME_META[selectedGame].title} · Solo
          </h2>

          <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
            <div>
              <div style={{ fontWeight: 600, marginBottom: 8 }}>Bot Difficulty</div>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 10 }}>
                {(['easy', 'medium', 'hard'] as Difficulty[]).map((d) => (
                  <button
                    key={d}
                    className={`btn ${difficulty === d ? 'btn-primary' : ''}`}
                    onClick={() => setDifficulty(d)}
                    style={{ textTransform: 'capitalize' }}
                  >
                    {d}
                  </button>
                ))}
              </div>
            </div>

            <div>
              <div style={{ fontWeight: 600, marginBottom: 8 }}>Controller</div>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, 1fr)', gap: 10 }}>
                <button
                  className={`btn ${soloController === 'local' ? 'btn-cyan' : ''}`}
                  onClick={() => setSoloController('local')}
                >
                  Keyboard &amp; touch
                </button>
                <button
                  className={`btn ${soloController === 'phone' ? 'btn-magenta' : ''}`}
                  onClick={() => setSoloController('phone')}
                >
                  Phone (scan QR)
                </button>
              </div>
            </div>

            {soloController === 'local' ? (
              <button className="btn btn-primary btn-lg" onClick={startSoloLocal}>
                Start Match
              </button>
            ) : (
              <button
                className="btn btn-primary btn-lg"
                disabled={creatingRoom}
                onClick={() => createNetworkRoom('solo', selectedGame, difficulty)}
              >
                {creatingRoom ? 'Connecting to Server...' : 'Create Pairing QR'}
              </button>
            )}

            {roomError && (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                <div style={{ color: 'var(--red)', fontWeight: 600, fontSize: '0.92rem' }}>{roomError}</div>
                <button className="btn btn-cyan" onClick={() => setShowSettings(true)}>
                  Set Server URL
                </button>
              </div>
            )}

            <button className="btn" onClick={() => setScreen('game-picker')}>
              ← Change Game
            </button>
          </div>
        </div>
      )}

      {/* LOBBY SCREEN (Couch Play, Online, or Solo with Phone) */}
      {screen === 'lobby' && room && (
        <div
          key="screen-lobby"
          className="glass-panel neon-edge-cyan panel-enter"
          style={{
            padding: 28,
            width: 'min(94vw, 880px)',
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))',
            gap: 24,
            alignItems: 'center',
            position: 'relative',
            zIndex: 2,
          }}
        >
          {/* Left: QR + Code */}
          <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 14 }}>
            <div className="qr-radar-wrap">
              <div className="qr-radar-ring" />
              <QrCodeBox url={joinUrl} size={215} />
            </div>
            <div className="code-badge">{room.code}</div>
            <div style={{ fontSize: '0.88rem', color: 'var(--muted)', textAlign: 'center' }}>
              Scan QR or open <strong>{joinUrl}</strong>
            </div>
            {room.mode === 'online' && (
              <button className="btn btn-cyan" onClick={copyInviteLink}>
                {copiedLink ? 'Invite Link Copied ✓' : 'Copy Invite Link'}
              </button>
            )}
          </div>

          {/* Right: Players & Controls */}
          <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
            <div>
              <span className="pill" style={{ marginBottom: 6 }}>
                {room.mode === 'couch'
                  ? 'Couch Play'
                  : room.mode === 'online'
                  ? 'Online Room'
                  : 'Solo + Phone'}
              </span>
              <h2 className="display-font" style={{ margin: '4px 0' }}>
                {GAME_META[room.game].title}
              </h2>
            </div>

            {room.mode === 'online' && (
              <label style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                <span style={{ fontSize: '0.88rem', color: 'var(--muted)' }}>Your Name</span>
                <input
                  className="input-field"
                  value={hostName}
                  onChange={(e) => setHostName(e.target.value)}
                  maxLength={20}
                />
              </label>
            )}

            {/* Switch game in lobby */}
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              {(['table-tennis', 'air-hockey', 'bowling'] as GameId[]).map((gid) => (
                <button
                  key={gid}
                  className={`btn ${room.game === gid ? 'btn-primary' : ''}`}
                  style={{ padding: '7px 12px', fontSize: '0.85rem' }}
                  onClick={() =>
                    socketClient.getSocket()?.emit(SOCKET_EVENTS.GAME_SELECT, {
                      game: gid,
                      difficulty,
                    })
                  }
                >
                  {GAME_META[gid].title}
                </button>
              ))}
            </div>

            {/* Player list */}
            <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              <div style={{ fontWeight: 600, fontSize: '0.92rem' }}>
                Players ({room.players.length}/{room.mode === 'solo' ? 1 : GAME_META[room.game].maxPlayers})
              </div>
              {room.players.length === 0 ? (
                <div style={{ color: 'var(--muted)', padding: '12px 0' }}>
                  Waiting for players to scan the QR code...
                </div>
              ) : (
                room.players.map((p) => (
                  <div
                    key={p.token}
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      padding: '10px 14px',
                      borderRadius: 12,
                      background: 'rgba(255,255,255,0.05)',
                      border: '1px solid rgba(255,255,255,0.1)',
                    }}
                  >
                    <span>
                      <strong>{p.name}</strong>{' '}
                      <span style={{ color: 'var(--muted)', fontSize: '0.85rem' }}>
                        ({p.isHost ? 'Host' : `Seat ${p.seat + 1}`})
                      </span>
                    </span>
                    <span className={`pill ${p.connected ? 'pill-good' : 'pill-warn'}`}>
                      {!p.connected
                        ? 'Reconnecting...'
                        : p.ready
                        ? 'Ready ✓'
                        : p.neutral
                        ? 'Calibrated'
                        : 'Joined'}
                    </span>
                  </div>
                ))
              )}
            </div>

            {(() => {
              const required =
                room.mode === 'solo' || room.game === 'bowling' ? 1 : 2;
              const canStart = room.players.length >= required;
              return (
                <button
                  className="btn btn-primary btn-lg"
                  disabled={!canStart}
                  onClick={() => launchMatch(room)}
                >
                  {canStart
                    ? 'Start Match'
                    : `Waiting for ${required - room.players.length} more player...`}
                </button>
              );
            })()}

            <button className="btn" onClick={goHome}>
              Cancel Room
            </button>
          </div>
        </div>
      )}

      {showSettings && (
        <SettingsModal
          settings={settings}
          onChange={updateSettings}
          onClose={() => setShowSettings(false)}
        />
      )}
    </div>
  );
};

const SettingsModal: React.FC<{
  settings: AppSettings;
  onChange: (patch: Partial<AppSettings>) => void;
  onClose: () => void;
}> = ({ settings, onChange, onClose }) => {
  const [serverUrlInput, setServerUrlInput] = useState(() => socketClient.getServerUrl() || '');

  const handleSaveClose = () => {
    socketClient.setServerUrlOverride(serverUrlInput);
    onClose();
  };

  return (
    <div
      style={{
        position: 'fixed',
        inset: 0,
        background: 'rgba(6,8,18,0.74)',
        display: 'grid',
        placeItems: 'center',
        zIndex: 50,
        padding: 20,
      }}
    >
      <div className="glass-panel neon-edge-cyan" style={{ padding: 26, width: 'min(92vw, 440px)' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 16 }}>
          <h2 className="display-font" style={{ margin: 0 }}>Settings</h2>
          <button className="btn" onClick={onClose} style={{ padding: '6px 12px' }}>✕</button>
        </div>

        <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
          <label style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <span>Sound Effects</span>
            <input
              type="checkbox"
              checked={settings.soundEnabled}
              onChange={(e) => onChange({ soundEnabled: e.target.checked })}
              style={{ width: 20, height: 20 }}
            />
          </label>

          <label style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <span>Controller Vibration</span>
            <input
              type="checkbox"
              checked={settings.vibrationEnabled}
              onChange={(e) => onChange({ vibrationEnabled: e.target.checked })}
              style={{ width: 20, height: 20 }}
            />
          </label>

          <div>
            <div style={{ marginBottom: 8 }}>Default Bot Difficulty</div>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 8 }}>
              {(['easy', 'medium', 'hard'] as Difficulty[]).map((d) => (
                <button
                  key={d}
                  className={`btn ${settings.defaultDifficulty === d ? 'btn-primary' : ''}`}
                  onClick={() => onChange({ defaultDifficulty: d })}
                  style={{ textTransform: 'capitalize', padding: '8px 10px' }}
                >
                  {d}
                </button>
              ))}
            </div>
          </div>

          <div>
            <div style={{ marginBottom: 6 }}>Multiplayer Server URL (for Vercel + Render)</div>
            <input
              className="input-field"
              value={serverUrlInput}
              onChange={(e) => setServerUrlInput(e.target.value)}
              placeholder="https://lumen-play-server.onrender.com"
              style={{ fontSize: '0.92rem' }}
            />
          </div>

          <div
            style={{
              padding: 12,
              borderRadius: 12,
              background: 'rgba(255,255,255,0.04)',
              border: '1px solid var(--border-subtle)',
              fontSize: '0.84rem',
              color: 'var(--muted)',
              lineHeight: 1.45,
            }}
          >
            <strong>Privacy Notice:</strong> Lumen Play stores only your chosen display name and a
            temporary session token in memory during your match. No accounts, tracking, or motion logs
            are persisted.
          </div>

          <button className="btn btn-primary" onClick={handleSaveClose}>Done</button>
        </div>
      </div>
    </div>
  );
};
