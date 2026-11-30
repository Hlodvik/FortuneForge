import { defineConfig } from 'vite'
import { fileURLToPath } from 'node:url'
export default defineConfig({ root: fileURLToPath(new URL('.', import.meta.url)), resolve: { dedupe: ['react', 'react-dom'] }, server: { host: '127.0.0.1', port: 5179, strictPort: true } })
