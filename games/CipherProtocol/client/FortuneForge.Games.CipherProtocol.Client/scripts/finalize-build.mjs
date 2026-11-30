import { copyFile, mkdir, readFile, writeFile } from 'node:fs/promises'

// A native release import and a neutral host import must both load the game-owned styles.
// Vite library mode extracts CSS without loading it from the JavaScript entry.
const entry = new URL('../dist/cipher-protocol.js', import.meta.url)
const css = await readFile(new URL('../dist/cipher-protocol.css', import.meta.url), 'utf8')
const code = await readFile(entry, 'utf8')
const install = `if(typeof document!=="undefined"&&!document.querySelector('style[data-cipher-protocol="v1"]')){const style=document.createElement("style");style.dataset.cipherProtocol="v1";style.textContent=${JSON.stringify(css)};document.head.appendChild(style);}\n`
await writeFile(entry, install + code)
// Keep the bundled win-number font's license with independently shipped releases.
await mkdir(new URL('../dist/licenses/', import.meta.url), { recursive: true })
await copyFile(new URL('../src/assets/fonts/bangers/OFL.txt', import.meta.url), new URL('../dist/licenses/Bangers-OFL.txt', import.meta.url))
