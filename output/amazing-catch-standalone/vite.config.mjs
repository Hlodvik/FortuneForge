import { defineConfig } from 'vite';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('.', import.meta.url));

export default defineConfig({
  root,
  server: { fs: { strict: true, allow: [root] } },
  build: {
    outDir: 'dist',
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (/node_modules[\\/](?:pixi-spine|@pixi-spine)[\\/]/.test(id)) return 'spine';
          if (/node_modules[\\/](?:pixi\.js|@pixi)[\\/]/.test(id)) return 'pixi';
        },
      },
    },
  },
});
