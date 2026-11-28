import basicSsl from '@vitejs/plugin-basic-ssl';
import { defineConfig } from 'vite';

export default defineConfig(({ mode }) => ({
  // Relative asset URLs, so dist/ works from any directory on a web server
  base: './',
  // `--mode https` (npm run dev:lan:https): self-signed certificate, needed for tilt steering
  plugins: mode === 'https' ? [basicSsl()] : [],
}));
