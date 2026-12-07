# Lumen Play: Build Plan

Owner: Avnish | Status: Planning, version 1.0 | Date: 6 December 2026

## 0. Context block for coding agents

Paste this at the top of every agent session.

| Item | Value |
| --- | --- |
| Product | Lumen Play, a browser game collection with three games |
| Games | Table Tennis, Air Hockey, Bowling |
| Surfaces | A Display (TV or laptop browser) renders the game. A Controller (phone browser) acts as the racket, the mallet, or the ball. |
| Modes | Solo against a bot, Online with friends, Couch Play on your TV |
| Stack | TypeScript throughout. Vite and Three.js on the client, Node.js with Socket.IO on the server, HTTPS deploy. cannon-es for bowling pins. |
| Authority | The Display (host client) runs all physics. The server relays messages and never simulates a game. |
| v1 scope | Three games in every mode. Doubles is a stretch goal. |
| Style | Dark, cinematic, neon glow, glass menus, 3D and 2D tables |

## 1. Overview

Lumen Play is a free browser game collection with three games: Table Tennis, Air Hockey, and Bowling. A TV or laptop shows the game, and phones become the controllers. No app download is needed. The name suits the glowing look, but check the domain and trademark before launch, because Lumen is a common brand name.

## 2. Home screen and modes

The home screen shows three mode buttons in this order, with these exact labels: Solo against a bot, Online with friends, Couch Play on your TV. A Join with code link sits below them. After a mode is chosen, the player picks one of the three games. Every game works in every mode.

| Mode | Players | Devices | Network | Controls |
| --- | --- | --- | --- | --- |
| Solo against a bot | 1 human vs bot | Display, plus an optional phone | Keyboard and touch work offline. Phone pairing uses the server. | Phone motion, keyboard, or on-screen touch |
| Online with friends | 2 humans, remote | Host device runs the match. Friends use any device. | Server relay over the internet | Phone motion, touch, or keyboard |
| Couch Play on your TV | 2 humans, same room | TV or laptop display, one phone per player | Server relay, ideally the same Wi-Fi | Phone motion, touch fallback |

### Games

| Game | Players | Play style | Motion input |
| --- | --- | --- | --- |
| Table Tennis | 1 vs bot, or 2 humans | Rallies to 11 | Swing to hit, tilt to aim |
| Air Hockey | 1 vs bot, or 2 humans | Live play to 7 | Tilt to move the mallet, push to strike |
| Bowling | 1 to 4 humans, or 1 vs bot | Turns, 10 frames | Flick to throw, wrist turn to curve |

Bowling plays in turns, so its online and couch rooms seat up to four players. In Solo, the bot bowls on its own turns.

### Solo against a bot flow

1. Choose difficulty: Easy, Medium, or Hard.
2. Choose a controller: Phone (scan QR) or Keyboard and touch.
3. Phone players calibrate, then the match starts.
4. The match goes to 11. The result screen offers Rematch or Home.

### Online with friends flow

1. The host taps Create room. The screen shows a link and a 4-letter code.
2. Friends open the link, or enter the code under Join with code, and type a name.
3. The lobby lists players. The host taps Start when two are in.
4. When the match ends, the result screen offers Rematch.

### Couch Play on your TV flow

1. The TV taps Create room. The screen shows a large QR code and the 4-letter code.
2. Each player scans the QR code, enters a name, and taps Ready.
3. Each phone calibrates. The TV lobby shows both players, and the host taps Start.
4. When the match ends, the result screen offers Rematch.

## 3. Functional requirements

| ID | Requirement | Modes |
| --- | --- | --- |
| FR-01 | Home shows the three mode buttons with exact labels | All |
| FR-02 | Create a room that returns a unique 4-letter code | Online, Couch, Solo with phone |
| FR-03 | Show a QR code that encodes the join URL /j/CODE | Couch, Online |
| FR-04 | Join by QR or code from any phone browser, with no app | Online, Couch, Solo with phone |
| FR-05 | Calibrate phone motion on join | Solo, Online, Couch |
| FR-06 | A phone motion produces an in-game action: a hit, a mallet move, or a bowling throw | All |
| FR-07 | On-screen touch controls for phones without motion access | All |
| FR-08 | Bot opponent at three difficulties for Table Tennis and Air Hockey, and a bot bowler for Bowling | Solo |
| FR-09 | Scoring per game: Table Tennis to 11 (win by 2, two serves each), Air Hockey to 7, Bowling standard 10 frames | All |
| FR-10 | Rejoin within 30 seconds after a screen lock or dropped connection | Online, Couch |
| FR-11 | Rooms expire after 10 minutes with no activity | Online, Couch |
| FR-12 | Show ping, with a warning above 250 ms | Online |
| FR-13 | Rematch without leaving the room | All |
| FR-14 | Sound effects, and vibration where the device supports it | All |
| FR-15 | Game picker shows the three games after a mode is chosen | All |
| FR-16 | Each game plugs into the shared room, controller, and motion pipeline through one game interface | All |
| FR-17 | Bowling supports 1 to 4 players taking turns | Online, Couch |

## 4. Rules and physics

### Table Tennis

The table is 274 cm by 152.5 cm, and the net is 15.25 cm high. World units are centimetres. The ball is 4 cm across.

Serve: the server holds the phone still for half a second, then flicks it upward. The ball must bounce once on the server's side, then land on the receiver's side.

Point losses: the ball hits the net, bounces twice on your side, leaves the table, or you fail to return it.

Scoring: first to 11, win by 2. Serves change every two points, and every point after 10 all.

Physics constants live in shared/constants.ts: gravity of 981 cm/s squared, a table bounce factor of 0.9, paddle bounce scaled by swing speed, a small air drag per frame, and visual-only spin in v1.

Hit test: at each swing event, compute the paddle position at the swing's timestamp by interpolation. A hit counts if the ball centre is within 8 cm of the paddle face. Direction comes from swing yaw, speed from swing magnitude capped at a maximum, and loft from face tilt.

Bot: it predicts where the ball will land on its side and moves toward that point. Top speed is 180, 250, or 340 cm/s for Easy, Medium, and Hard. Reaction delay is 300, 200, or 120 ms. Aim error is 15, 8, or 3 cm.

### Air Hockey

The table is 240 cm by 120 cm. The puck is 7.6 cm across, and each goal opening is 30 cm wide. Both the puck and the mallet are circles on a flat table, so the physics is 2D circle collision.

Scoring: first to 7 goals. The match ends at 7, with no win-by-two rule.

Mallet control: tilt the phone to move the mallet on your half. Tilting sideways moves it across the table, and tilting forward or back moves it toward or away from the centre line. A dead zone of 3 degrees keeps it still, and full range is reached at 30 degrees.

Strike: a quick forward push adds the mallet speed to the puck. Puck speed is capped at 600 cm/s so rallies stay readable.

Bot: the bot mallet tracks the puck on its half. Top speed is 300, 450, or 600 cm/s for Easy, Medium, and Hard. Reaction delay is 250, 150, or 80 ms.

### Bowling

The lane is 18.29 m long, with 10 pins in a triangle. Each pin is 38.1 cm tall, and the ball is 21.6 cm across.

Throw: the phone is the ball. Hold it still at the start, then flick it forward. Flick speed sets the power, the phone yaw at release sets the aim line, and the wrist turn during the flick sets the curve. Speed is capped to keep throws realistic.

Physics: cannon-es rigid bodies for the ball and pins. Pins that have come to rest are put to sleep to keep the frame rate steady. Spin comes from an initial angular velocity.

Scoring: standard 10-frame scoring. A strike is 10 plus the next two rolls, a spare is 10 plus the next roll, and the tenth frame gives bonus rolls. Each frame allows two throws, and a strike ends the frame early.

Bot: the bot bowls on its own turns. Aim spread is 6, 3, or 1.5 degrees for Easy, Medium, and Hard.

## 5. Controls and motion mapping

| Phone signal | Game meaning | Default |
| --- | --- | --- |
| Acceleration above threshold | Swing: triggers a hit check | 12 m/s squared, 300 ms cooldown |
| Direction of the phone during a swing | Ball direction | Relative to calibrated neutral |
| Tilt forward or back | Face open (loop) or closed (drive and smash) | Main shot-type control |
| Tilt left or right during a swing | Sidespin | Subtle, capped at 15 degrees |
| Gentle tilt while idle | Footwork, slides the paddle along your side | Full width at 30 degrees |

Calibration: hold the phone in a ready pose for one second to store the neutral angle. Include a Recalibrate button.

Sampling: throttle motion to 30 Hz and send it as volatile messages, which may be dropped. Swing events are reliable and are never dropped.

Replay tuning: record raw motion frames during tests, then replay them offline through the hit logic. Thresholds get tuned without a phone in hand.

Touch fallback: on-screen Forehand, Backhand, and Lob buttons, plus a drag pad for footwork. Each one sends the same event type as a swing.

### Game-specific controls

| Game | Phone action | Result |
| --- | --- | --- |
| Table Tennis | Swing forward | Hits the ball. Swing speed sets the power. |
| Table Tennis | Tilt forward or back during the swing | Loops or drives the ball |
| Air Hockey | Tilt sideways, forward, or back | Moves the mallet across your half |
| Air Hockey | Quick forward push | Strikes the puck |
| Bowling | Hold still, then flick forward | Throws the ball. Flick speed sets the power. |
| Bowling | Phone yaw at release | Sets the aim line |
| Bowling | Wrist turn during the flick | Sets the hook or curve |

## 6. Architecture

```
Display (TV or laptop)        Room server (Node + Socket.IO)     Controller (phone)
- menus, table, physics  <-->  - rooms, codes, tokens       <-->  - join page
- bot, renderer               - relays messages only                - calibration
- hosts the match             - no game logic                       - motion and touch
```

| Component | Responsibility | Lives in |
| --- | --- | --- |
| Display client | Menus, game picker, renderer, match flow | client/display |
| Game modules | One per game. Each holds its rules, physics, bot, and scoring. | client/games |
| Controller client | Join page, calibration, motion sender, touch pad | client/controller |
| Room server | Rooms, codes, session tokens, relay, cleanup | server |
| Shared package | Types, event names, constants, game interface | shared |

Every game implements one interface, so the room, controller, and motion code stay the same for all three games:

```ts
interface LumenGame {
  id: 'table-tennis' | 'air-hockey' | 'bowling';
  minPlayers: number;
  maxPlayers: number;
  modes: Array<'solo' | 'couch' | 'online'>;
  init(room: Room): void;
  onMotion(player: Player, frame: MotionFrame): void;
  onSwing(player: Player, swing: Swing): void;
  onTouch(player: Player, touch: Touch): void;
  update(dt: number): void;   // fixed 60 Hz step
  render(scene: Scene): void;
  isOver(): boolean;
}
```

Authority: the host client runs the match. In Couch Play the TV is the host. In Online play, the device that created the room is the host. Controllers send input only.

Clock sync: every two seconds, each client exchanges timestamps with the server to estimate its clock offset, so swings can be timed on the host's clock.

Interpolation: the host draws remote paddles about 100 ms behind the latest data to hide jitter.

Latency targets: under 100 ms from phone to display on one Wi-Fi network, and under 200 ms over the internet.

## 7. Data model

```ts
type Mode = 'solo' | 'couch' | 'online';
type GameId = 'table-tennis' | 'air-hockey' | 'bowling';
type Room = { code: string; mode: Mode; game: GameId; status: 'lobby' | 'playing' | 'ended';
  hostId: string; players: Player[]; lastActivity: number };
type Player = { token: string; name: string; side: 'near' | 'far'; seat: number;
  connected: boolean; neutral: { beta: number; gamma: number } | null };
type MotionFrame = { t: number; ax: number; ay: number; az: number; beta: number; gamma: number };
type Swing = { t: number; speed: number; yaw: number; face: number };
type Touch = { t: number; action: 'forehand' | 'backhand' | 'lob' | 'move' | 'strike'; x?: number; y?: number };
type Score = { points: number[]; server?: 'near' | 'far'; frame?: number; deuce?: boolean };
```

## 8. Socket events

| Event | Direction | Delivery | Notes |
| --- | --- | --- | --- |
| room:create | Host to server | Ack | Sends the game id. Returns the room code. |
| room:join | Player to server | Ack | Sends code, token, and name. Returns seat. |
| game:select | Host to all | Reliable | Sets the game for the room before the match starts |
| room:state | Server to all | Reliable | Lobby list, game, status, connection flags |
| ctrl:motion | Controller to server to host | Volatile, 30 Hz | MotionFrame. Stale frames are dropped. |
| ctrl:swing | Controller to server to host | Reliable | A hit, a bowling throw, or a strike |
| ctrl:touch | Controller to server to host | Reliable | Touch event, including footwork and mallet moves |
| match:start | Host to all | Reliable | Starts the match and sets the first server or turn |
| match:score | Host to all | Reliable | Score, frame, and the current server or turn |
| clock:ping | Client and server | Every 2 s | Clock offset estimate |
| room:leave | Any to server | Reliable | An explicit leave frees the seat at once. A dropped connection holds it for 30 s. |

## 9. Tech stack

| Layer | Choice | Reason |
| --- | --- | --- |
| Display | Vite, TypeScript, Three.js | One renderer for all three games |
| UI screens | React, for menus, game picker, and lobby only | Keeps the game loops outside React |
| Physics: Table Tennis | Custom 3D ball physics, fixed 60 Hz step | Few forces, so no library is needed |
| Physics: Air Hockey | Custom 2D circle collisions | Puck and mallet are circles on a flat table |
| Physics: Bowling | cannon-es rigid bodies for ball and pins | Pins need real tipping and collision |
| Realtime | Node.js and Socket.IO | Rooms, reconnect, and volatile emits built in |
| QR codes | qrcode npm package, on the display | Renders the join QR |
| Phone | Plain web page with a PWA manifest | No install needed |
| Audio | Web Audio API, small files under 500 KB total | Fast loading on phones |
| Hosting | Render or Fly.io, HTTPS, custom domain | Motion sensors need a secure context |
| Testing | Vitest for logic, Playwright for flows, recorded motion logs for tuning | Repeatable tests without a phone |
| Later | Postgres (Supabase) for profiles and leaderboards | Outside v1 |

## 10. Design direction

| Element | Direction |
| --- | --- |
| Palette | Near-black background with electric cyan and magenta accents |
| Menus | Glass panels with blur and thin neon edges |
| Table and ball | 3D table with bloom glow. The ball leaves a short light trail. |
| Phone screen | One large swing area, text at least 16 px, a big Ready button, high contrast |
| Typography | One display face for titles, one clean sans-serif for the UI |
| Motion | Short, purposeful animations. Nothing blocks a hit. |

## 11. Repository layout

```
lumen-play/
  server/                 Node, Socket.IO, rooms, relay, cleanup
  client/
    display/              menus, game picker, renderer, match flow
    games/
      table-tennis/       rules, physics, bot, scoring
      air-hockey/         rules, physics, bot, scoring
      bowling/            rules, cannon-es physics, bot, scoring
    controller/           join page, calibration, motion, touch
  shared/                 types, event names, constants, game interface
  tests/                  unit, integration, replay
  docs/                   this plan and the handoff log
```

## 12. Phases

Each phase ends with a Done when check. An agent should not start the next phase until the current one passes. Table Tennis is built first and proves the shared engine. Air Hockey and Bowling then reuse it.

### Phase 0: Motion spike (2 to 3 days)

Goal: prove the swing and tilt feel right, and measure latency, before building anything else.

Tasks: a phone page logs devicemotion and sends it over a WebSocket to a laptop on the same Wi-Fi. The laptop logs swing peaks, tilt readings, and ping, and saves a raw motion log for replay.

Done when: 10 of 10 deliberate swings register exactly once, tilt readings stay within 3 degrees while the phone is held still, and median one-way latency is written into the handoff log.

Out of scope: rendering, menus, rooms.

### Phase 1: Game framework and Table Tennis solo (about 2 to 3 weeks)

Goal: a playable Table Tennis match on one device with no network, built on the shared game interface.

Tasks: the game interface and fixed 60 Hz loop; scene, table, net, ball physics, keyboard and mouse paddle, serve rules, scoring to 11, a bot at three difficulties, and a result screen. All tunable numbers go in shared/constants.ts.

Done when: a full Table Tennis match completes at each difficulty, and unit tests pass for scoring, bounce rules, and bot movement.

Out of scope: phones, rooms, Air Hockey, Bowling.

### Phase 2: Rooms and pairing (about 1 week)

Goal: a TV or laptop creates a room with a chosen game, and phones join by QR code or code.

Tasks: server with create, join, leave, and reconnect; game selection in the room; a code generator that skips 0, O, 1, and I; room expiry after 10 idle minutes; a QR code for /j/CODE; lobby broadcasts; the Join with code screen.

Done when: two phones join by QR, one phone rejoins after its screen locks, idle rooms are removed, and a script opens 50 rooms with no errors.

Out of scope: new game logic.

### Phase 3: Couch Play with Table Tennis (about 1 to 2 weeks)

Goal: two phones play a full Table Tennis match on a TV.

Tasks: controller page with permission, calibration, 30 Hz motion, swing events, and touch fallback; TV layout with a large scoreboard; Wake Lock on the TV and the phones; swing-to-hit mapping with footwork.

Done when: two phones finish a match to 11 on one Wi-Fi network, and in a 20-swing test each playtester gets at least 16 deliberate swings to register on the first try.

Out of scope: internet play.

### Phase 4: Online with friends, Table Tennis (about 1 to 2 weeks)

Goal: friends on different networks finish a Table Tennis match together.

Tasks: invite link and code on the Create screen; host clock sync; ping badge with a warning above 250 ms; a host disconnect pauses the match for 30 seconds, then ends it; rematch; keyboard and touch controls for remote players.

Done when: two players on different networks, one of them on mobile data, complete a match, and the ping badge updates during it.

Out of scope: spectators.

### Phase 5: Air Hockey (about 1 to 2 weeks)

Goal: Air Hockey works in all three modes.

Tasks: 2D physics and the mallet, with tilt mapped to mallet position and a quick push mapped to a strike; a bot at three difficulties; first-to-7 scoring; Solo, Online, and Couch Play using the same flows as Table Tennis; the Air Hockey card in the game picker.

Done when: a full match to 7 completes in each mode, and in a 20-move test each playtester lands the mallet within 5 cm of a marked target on at least 15 tries.

Out of scope: new modes.

### Phase 6: Bowling (about 2 weeks)

Goal: Bowling works in all three modes, with 1 to 4 players taking turns.

Tasks: cannon-es ball and pin bodies, with resting pins put to sleep; flick-to-throw with aim and curve from phone yaw and wrist turn; standard 10-frame scoring; turn order for up to four players; a bot bowler at three difficulties; a scoreboard that shows every frame.

Done when: a full 10-frame game matches a reference scoring calculator on five recorded scorecards, and four phones complete a turn-based game in Couch Play.

Out of scope: custom lane art and detailed pin models beyond the basic set.

### Phase 7: Home menu, game picker, polish, and audio (about 1 to 2 weeks)

Goal: a first-time user picks a mode, picks a game, and plays without help.

Tasks: home screen with the three exact mode buttons and Join with code; game picker with three cards; glass menus and neon styling; ball trails and hit sparks; sound effects for each game; Android vibration; settings for sound and default difficulty.

Done when: any game in any mode is reachable from home in three taps or fewer, and three testers finish a first match in each game without asking questions.

Out of scope: accounts, leaderboards.

### Phase 8: Harden and ship (about 1 week)

Goal: a public URL that works on real devices for all three games.

Tasks: HTTPS deploy on a custom domain; test on iOS Safari, Android Chrome, and Samsung Internet; an open-in-browser tip for in-app browsers; rate limits on room creation and message frequency; error and offline screens; a short privacy notice (names and session tokens only, no accounts); domain and trademark check.

Done when: all three browsers finish a match in each game from the public URL, and a load test with 100 simultaneous phones passes.

Out of scope: new features.

Total: about 12 to 16 weeks part-time. Table Tennis is playable solo after Phase 1, and Couch Play is ready after Phase 3, so something can be shown early.

## 13. Testing

Unit tests cover scoring, bounce and hit rules, the bot in each game, and bowling frame scoring. Integration tests run socket events with two simulated clients. Replay tests feed recorded motion logs into each game's hit and mallet logic to tune thresholds without a phone.

Device matrix: iPhone on Safari, Android on Chrome and Samsung Internet, laptop on Chrome and Firefox, and a TV through a laptop. Playtest each game with five people at its phase gate.

## 14. Risks

| Risk | Impact | Mitigation |
| --- | --- | --- |
| Latency over the internet | Timing feels off in Table Tennis and Air Hockey | Host interpolation, ping badge, and a recommendation to use one Wi-Fi network for Couch Play |
| Noisy motion sensors | Missed hits, false strikes, or drifting mallets | Thresholds plus cooldown, calibration, and replay tuning |
| iOS permission and screen locks | Phone disconnects | Permission requested on tap, Wake Lock, 30 s rejoin window |
| Phone flies out of a hand | Injury or damage | Warning on join to use a wrist strap, and a swing speed cap |
| Weak smart-TV browsers | Blank or laggy TV, worse with bowling physics | Recommend a laptop or Android TV browser, and test on the target device |
| Bowling physics cost | Frame drops on TV browsers | Sleep resting bodies, cap the pin count at 10, and test the frame rate on the target device |
| Three games multiply the test work | Bugs slip through | One shared engine and interface, per-game unit tests, and a phase gate for each game |
| Name clash for Lumen | Forced rebrand later | Check domain and trademark before public launch |
| Scope creep (doubles, accounts, more games) | Delayed launch | Keep the out-of-scope list, and treat extras as stretch goals after Phase 8 |

## 15. Out of scope for v1

Doubles with four phones in Table Tennis or Air Hockey, accounts and profiles, leaderboards, spectator mode, native apps, chat, in-app purchases, and games beyond the three in v1.

## 16. Decisions and defaults

| Decision | Default | Agent may change it? |
| --- | --- | --- |
| Number of games in v1 | Three: Table Tennis, Air Hockey, Bowling | No |
| Who runs physics | The host client | No, without a new plan |
| Game picker placement | After the mode is chosen | Yes, during Phase 7 |
| Bowling physics library | cannon-es | Yes, if the frame rate fails on TV browsers |
| Air Hockey match length | First to 7, no win-by-two | Yes, after playtests |
| Bowling players | 1 to 4, in turns | No |
| Serve method (Table Tennis) | Flick after a still hold | Yes, during Phase 3 |
| Doubles | Not in v1 | No |
| Accounts | None, names only | No |
| Hosting | Render | Yes |
| Bot difficulty values | As in section 4 | Yes, after playtests |

## 17. Handoff log template

Each agent session adds one row.

| Date | Phase | Done | Decisions | Open issues | Next step |
| --- | --- | --- | --- | --- | --- |
|  |  |  |  |  |  |
