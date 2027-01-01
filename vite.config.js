import { defineConfig } from 'vite';
import { reports } from './tools/reports/plugin.mjs';

export default defineConfig({
  plugins: [reports()],
  server: {
    watch: { ignored: ['**/feedback/**', '**/chyby/**', '**/hodnocení/**'] },
    allowedHosts: ['richards-mac-mini.tailda07ce.ts.net'], // přístup přes Tailscale
  },
});
