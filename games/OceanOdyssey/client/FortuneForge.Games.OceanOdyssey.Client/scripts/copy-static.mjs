import { cpSync } from 'node:fs'
import build from '../tsconfig.build.json' with { type: 'json' }

const { compilerOptions } = build
const source = new URL('../' + compilerOptions.rootDir + '/', import.meta.url)
const target = new URL('../' + compilerOptions.outDir + '/', import.meta.url)
for (const path of ['assets/prismfall', 'prismfall.css', 'lights.css', 'overlay.css', 'reels.css']) {
  cpSync(new URL(path, source), new URL(path, target), { recursive: true })
}
