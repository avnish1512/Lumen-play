# Lumen Play

Browser arcade with **Table Tennis**, **Air Hockey**, and **Bowling** controlled by your phone or keyboard/mouse.

## Local Development

```bash
npm install
npm run dev
```

- Display client: `http://localhost:5173`
- Socket.IO room server: `http://localhost:3001`

## Deploying to Vercel

1. **Import the GitHub repo into Vercel** — [vercel.json](vercel.json) is preconfigured (`npm run build:client`, output `dist`, and SPA rewrites so `/j/CODE` QR join URLs resolve without 404s).
   - **All 3 games & all 3 modes** (`Solo against a bot`, `Couch Play on your TV`, and `Online with friends`) work **out of the box on Vercel**! When no dedicated Socket.IO server URL is set, the client automatically uses peer-to-peer WebRTC DataChannels (`PeerTransportSocket` via `peerjs`).
2. **Optional dedicated Socket.IO Server (for strict corporate/cellular NATs)**:
   - Deploy the Node.js + Socket.IO server (`server/index.ts`) to a WebSocket host such as **Render** (using [render.yaml](render.yaml)), **Railway**, or **Fly.io**.
   - Set `VITE_SERVER_URL=https://your-socket-server.onrender.com` in **Vercel → Project Settings → Environment Variables** (or paste it into **Settings → Multiplayer Server URL** in the app).

## Scripts

- `npm run typecheck` — TypeScript check
- `npm test` — Vitest unit, integration, and motion replay tests
- `npm run build` — Build client (`dist/`) and server (`dist-server/`)
- `npm start` — Run production Node + Socket.IO server
