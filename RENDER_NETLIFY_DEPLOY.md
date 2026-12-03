# Deploy the aquarium: Netlify frontend + Render multiplayer server

## Architecture
- Netlify builds and serves the Vite frontend from `dist/`.
- Render runs `server.cjs` and accepts WebSocket connections at `/swim-multiplayer-<ROOM>`.
- The frontend uses `VITE_MULTIPLAYER_SERVER_URL` to connect directly to Render over WSS.

## 1. Push the project to GitHub
Upload the contents of this folder to the root of a GitHub repository. Do not upload `.git`, `node_modules`, `dist`, `.env`, or `room-saves`.

## 2. Deploy the backend on Render
Create **New → Web Service**, connect the repository, and set:
- Runtime: Node
- Build command: `npm ci`
- Start command: `npm start`
- Instance type: Free (for testing)
- Health check path: `/healthz`

After deployment, copy the service URL, e.g. `https://your-aquarium-server.onrender.com`. Render automatically provides HTTPS/WSS; do not add certificates or a port number.

## 3. Deploy the frontend on Netlify
Import the same GitHub repository as a new site. The included `netlify.toml` sets the build command to `npm ci && npm run build` and publish directory to `dist`.

After the first deploy, copy the Netlify URL, e.g. `https://your-aquarium.netlify.app`.

## 4. Set environment variables
The frontend already defaults to `wss://aquarium3d.onrender.com`, so this step is optional. To point it at a different relay, open **Site configuration → Environment variables** on Netlify and add:
- Key: `VITE_MULTIPLAYER_SERVER_URL`
- Value: `wss://your-aquarium-server.onrender.com`
Then trigger a new deploy so Vite embeds the value in the frontend build. Players can also paste a relay in the in-app **Server URL** box, which overrides both.

On Render, open the Web Service **Environment** page and add:
- Key: `AQUARIUM_ALLOWED_ORIGINS`
- Value: `https://your-aquarium.netlify.app`
Save and redeploy. If you later add another trusted frontend domain, append it separated by a comma.

## 5. Verify
1. Open `https://your-aquarium-server.onrender.com/healthz`; it should return JSON with `ok: true`.
2. Open the Netlify site in two separate browsers.
3. Host a room in one and join from the other using the invite link/code.
4. Test fish contributions, chat, decorations, player list, and reconnection.
5. In browser DevTools → Network → WS, confirm the request to `wss://your-aquarium-server.onrender.com/swim-multiplayer-ROOMCODE` upgrades successfully (HTTP 101).

## If a join keeps connecting, disconnecting and reconnecting
1. **Server URL not baked into the build.** `VITE_MULTIPLAYER_SERVER_URL` is read at build time; after setting or changing it on Netlify you must trigger a new deploy. Without it the page tries the same origin as Netlify, which has no WebSocket relay and fails immediately.
2. **Two tabs of the same browser.** Each tab now gets its own diver session id, but a stale tab can still hold the room. Close the other tab before joining, or use two different browsers.
3. **Relay port.** The relay binds to `PORT` when the host provides one (Render does) and to 3003 locally. If Render reports the service as live but sockets die instantly, check the Render logs for the port line.
4. **Health check.** `GET /healthz` returns JSON `{ ok: true, ... }`.
5. **Cold start.** A sleeping free Render service can take 30–60 s to wake; the client retries with growing delays and then stops after about 45 s. Reload and retry once the service is awake.

## Free-tier limitations
- Render Free web services spin down after 15 minutes without inbound traffic; the first connection after sleep can take around a minute.
- Render Free web services have ephemeral filesystems. The current `room-saves/` JSON save implementation is useful while the process is running, but it is NOT durable across restarts, sleep, or deploys. Use a persistent database such as a separately configured hosted Postgres/Supabase database before relying on permanent saved aquariums.
- Netlify environment variables prefixed with `VITE_` are included in client-side code. Never put secrets in them.


## Mobile 3D swim controls
On touch devices, 3D swim mode displays a FEED button plus hold-to-swim UP and DOWN buttons on the right side. The existing left-side joystick still controls forward/back/strafe movement. These controls are part of the frontend build and need no extra Render or Netlify environment variables.
