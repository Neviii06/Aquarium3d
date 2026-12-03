import { defineConfig } from 'vite';

// The multiplayer relay (server.cjs) listens on 3003. The browser always talks
// to the same origin as the page, so both the dev server AND the production
// preview server must forward /swim-multiplayer-* (WebSocket) to it.
// If you serve the built site from nginx/Caddy instead, see DEPLOY.md.
const multiplayerProxy = {
  '/swim-multiplayer': {
    target: 'http://localhost:3003',
    ws: true,
    changeOrigin: true,
  },
};

export default defineConfig({
  server: {
    host: '0.0.0.0',
    port: 3001,
    allowedHosts: true,
    proxy: multiplayerProxy,
  },
  preview: {
    host: '0.0.0.0',
    port: 3001,
    allowedHosts: true,
    proxy: multiplayerProxy,
  },
});
