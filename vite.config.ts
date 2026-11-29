import basicSsl from '@vitejs/plugin-basic-ssl';
import { defineConfig } from 'vite';
import { roomServer } from './server/vite-plugin.ts';

export default defineConfig(({ mode }) => ({
  // Relative asset URLs, so dist/ works from any directory on a web server
  base: './',
  // Room codes on the dev server (the real site runs public/signal.php);
  // `--mode https` (npm run dev:lan:https): self-signed certificate, needed for tilt steering
  plugins: [roomServer(), ...(mode === 'https' ? [basicSsl()] : [])],
  // Multiplayer peers must run the same build (net/room.ts compares it before joining)
  define: { __BUILD_ID__: JSON.stringify(new Date().toISOString()) },
  // The game and its items page (net-test.html stays dev-only)
  build: { rollupOptions: { input: { main: 'index.html', items: 'items.html' } } },
}));
