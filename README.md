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
   - **Solo against a bot (Keyboard & touch)** works out of the box on Vercel with no backend.
2. **Multiplayer & Phone Controllers (`Couch Play`, `Online with friends`, `Solo + Phone`)**:
   - Vercel Serverless Functions are stateless and do not support persistent WebSocket/Socket.IO rooms.
   - Deploy the Node.js + Socket.IO server (`server/index.ts`) to a WebSocket host such as **Render** (using the included [render.yaml](render.yaml)), **Railway**, or **Fly.io**.
   - In your **Vercel Project → Settings → Environment Variables**, set:
     ```
     VITE_SERVER_URL=https://your-socket-server.onrender.com
     ```
   - Optionally set `CORS_ORIGIN=https://your-app.vercel.app` on the Socket.IO server.
   - Trigger a redeploy in Vercel so Vite embeds `VITE_SERVER_URL`.

## Scripts

- `npm run typecheck` — TypeScript check
- `npm test` — Vitest unit, integration, and motion replay tests
- `npm run build` — Build client (`dist/`) and server (`dist-server/`)
- `npm start` — Run production Node + Socket.IO server
