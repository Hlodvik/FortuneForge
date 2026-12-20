import { useEffect, useRef } from 'react'
import { cloudSize, makeAtmosphere } from './atmosphere.js'

const surfaces = new Set<CanvasRenderingContext2D>()
let render: ReturnType<typeof makeAtmosphere> | undefined
let frame: ImageData | undefined
let animation = 0
let previous = 0

// A single sphere projection and one draw per frame serve every visible gas giant.
function tick(now: number) {
  if (!surfaces.size) return
  if (now - previous >= 1000 / 30 - 1) {
    previous = now
    render ??= makeAtmosphere()
    frame ??= new ImageData(cloudSize, cloudSize)
    render(frame.data, now / 1000)
    for (const context of surfaces) context.putImageData(frame, 0, 0)
  }
  animation = requestAnimationFrame(tick)
}

export function PlanetClouds() {
  const canvas = useRef<HTMLCanvasElement>(null)
  useEffect(() => {
    const context = canvas.current?.getContext('2d')
    if (!context) return
    const motion = window.matchMedia('(prefers-reduced-motion: reduce)')
    const stop = () => {
      surfaces.delete(context)
      if (!surfaces.size) cancelAnimationFrame(animation)
    }
    const update = () => {
      if (document.hidden || motion.matches) {
        stop()
        context.clearRect(0, 0, cloudSize, cloudSize)
      } else {
        if (!surfaces.size) animation = requestAnimationFrame(tick)
        surfaces.add(context)
      }
    }
    update()
    motion.addEventListener('change', update)
    document.addEventListener('visibilitychange', update)
    return () => {
      stop()
      motion.removeEventListener('change', update)
      document.removeEventListener('visibilitychange', update)
    }
  }, [])
  return <canvas className="pf-clouds" aria-hidden="true" ref={canvas} width={cloudSize} height={cloudSize} />
}
