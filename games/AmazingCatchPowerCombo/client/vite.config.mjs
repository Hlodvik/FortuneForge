import { defineConfig } from 'vite';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { GAME_DISPLAY_NAME, GAME_LOGO } from './src/branding.mjs';

const clientRoot = fileURLToPath(new URL('.', import.meta.url));
const packageRoot = path.dirname(clientRoot);

export default defineConfig({
  root: packageRoot,
  publicDir: path.join(clientRoot, 'public'),
  base: './',
  plugins: [{ name: 'game-branding', transformIndexHtml: html => html
    .replaceAll('__GAME_DISPLAY_NAME__', GAME_DISPLAY_NAME)
    .replaceAll('__GAME_ICON__', `../${GAME_LOGO.path}`) }],
  server: { fs: { allow: [packageRoot], deny: ['.env', '.env.*', '**/.local/**', '**/*.pem'] } },
  build: {
    outDir: path.join(packageRoot, 'dist/client'),
    emptyOutDir: true,
    target: 'es2022',
    rollupOptions: {
      preserveEntrySignatures: 'strict',
      input: {
        index: path.join(clientRoot, 'index.html'),
        game: path.join(clientRoot, 'src/entry.mjs'),
      },
      output: { entryFileNames: chunk => chunk.name === 'game' ? 'power-combo.mjs' : 'assets/[name]-[hash].js' },
    },
  },
});
