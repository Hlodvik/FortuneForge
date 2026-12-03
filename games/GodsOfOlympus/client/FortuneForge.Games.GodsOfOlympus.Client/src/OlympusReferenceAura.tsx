import { useEffect, useRef } from 'react'
import { usePrefersReducedMotion } from '@fortuneforge/slot-client-core'
import blue from './assets/art/reference/aura-blue.png'
import pink from './assets/art/reference/aura-pink.png'
import particles from './assets/art/reference/aura-particles.png'
import { OLYMPUS_AURA, sampleOlympusAura } from './olympusAuraMotion'

const textures: Record<string, string> = { 'aura-blue.png': blue, 'aura-pink.png': pink, 'aura-particles.png': particles }

/** The reference's eight backdrop meshes, opacity keys and deformation curves. */
export function OlympusReferenceAura() {
  const canvas = useRef<HTMLCanvasElement>(null)
  const reduced = usePrefersReducedMotion()
  useEffect(() => {
    const element = canvas.current
    if (!element) return
    const context = element.getContext('2d')
    if (!context) return
    let alive = true, frame = 0
    const images = new Map<string, HTMLImageElement>()
    const loading = Object.entries(textures).map(async ([name, source]) => {
      const image = new Image(); image.src = source
      await image.decode(); images.set(name, image)
    })
    void Promise.all(loading).then(() => {
      if (!alive) return
      const start = performance.now()
      const draw = (time: number) => {
        if (!alive) return
        const bounds = element.getBoundingClientRect()
        const panel = element.parentElement?.querySelector('.olympus-celebration__content')?.getBoundingClientRect()
        const density = Math.min(2, window.devicePixelRatio || 1)
        const width = Math.max(1, Math.round(bounds.width * density)), height = Math.max(1, Math.round(bounds.height * density))
        if (element.width !== width || element.height !== height) { element.width = width; element.height = height }
        context.setTransform(1, 0, 0, 1, 0, 0); context.clearRect(0, 0, width, height)
        const scale = (panel?.width ?? bounds.width) / OLYMPUS_AURA.projectionWidth * density
        context.setTransform(scale, 0, 0, scale, width / 2, height / 2)
        const elapsed = reduced ? OLYMPUS_AURA.enterSeconds : (time - start) / 1000
        for (const layer of OLYMPUS_AURA.layers) {
          const mesh = sampleOlympusAura(layer, elapsed)
          const image = images.get(layer.image)
          if (!image || mesh.opacity <= 0) continue
          context.globalAlpha = mesh.opacity
          context.globalCompositeOperation = layer.additive ? 'lighter' : 'source-over'
          context.drawImage(image, mesh.x, mesh.y, mesh.width, mesh.height)
        }
        element.dataset.referenceAura = 'rendered'
        if (!reduced) frame = requestAnimationFrame(draw)
      }
      draw(start)
    }).catch(() => { /* A failed cosmetic asset must never interfere with settlement or dismissal. */ })
    return () => { alive = false; cancelAnimationFrame(frame) }
  }, [reduced])
  return <canvas ref={canvas} className="olympus-reference-aura" aria-hidden="true" />
}
