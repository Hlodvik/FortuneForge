import { defineConfig } from 'vite'

export default defineConfig({
  base: './',
  build: {
    emptyOutDir: false,
    lib: { entry: { 'cipher-protocol': 'src/index.tsx', manifest: 'src/manifest.ts' }, formats: ['es'], fileName: (_format, name) => `${name}.js`, cssFileName: 'cipher-protocol' },
    rollupOptions: { external: ['react', 'react-dom', 'react/jsx-runtime'] },
  },
})
