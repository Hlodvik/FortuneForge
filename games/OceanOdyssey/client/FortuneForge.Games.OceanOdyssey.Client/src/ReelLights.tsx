import { useEffect, useRef } from 'react'
import { drawAward, drawExpansion, expansionTime } from './effects.js'
import type { Frame } from './Reels.js'

export function ReelLights({ frame }: { frame: Frame }) {
  const canvas = useRef<HTMLCanvasElement>(null)
  useEffect(() => {
    const node = canvas.current
    const ctx = node?.getContext('2d')
    if (!node || !ctx || !frame.step || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return
    const step = frame.step
    const sequence = frame.sequence
    const column = step.expanded[0]
    const origin = { column, row: step.grid[column]?.indexOf('wild') }
    const duration = sequence?.duration ?? expansionTime(!!frame.fast)
    const start = performance.now()
    let animation = 0
    function resize() {
      const ratio = Math.min(2, window.devicePixelRatio || 1)
      node!.width = Math.round(node!.clientWidth * ratio)
      node!.height = Math.round(node!.clientHeight * ratio)
    }
    const observer = new ResizeObserver(resize)
    observer.observe(node)
    resize()
    const draw = (now: number) => {
      const elapsed = now - start
      const { width, height } = node
      ctx.clearRect(0, 0, width, height)
      if (elapsed >= duration) return
      if (sequence) drawAward(ctx, sequence, elapsed, width / 5, height / 3)
      else drawExpansion(ctx, origin, elapsed / duration, width / 5, height / 3)
      animation = requestAnimationFrame(draw)
    }
    animation = requestAnimationFrame(draw)
    return () => {
      cancelAnimationFrame(animation)
      observer.disconnect()
    }
  }, [frame])
  const sequence = frame.sequence
  return <>
    <canvas ref={canvas} className="pf-lights" aria-hidden="true" />
    {sequence && ['Combo', 'Super combo', 'Mega combo'].slice(0, sequence.tiers).map((text, i) =>
      <div key={text} className={'pf-combo pf-combo-' + i} aria-hidden="true"
        style={{ animationDelay: (340 + 610 * i) * sequence.rate + 'ms',
          animationDuration: (i === sequence.tiers - 1 ? 930 : 650) * sequence.rate + 'ms' }}>
        <span data-title={text}>{text}</span>
      </div>)}
  </>
}

export function StarBeam() {
  return <div className="pf-beam" aria-hidden="true">
    {Array.from({ length: 16 }, (_, i) => <i key={i} style={{
      left: (7 + ((i * 37) % 86)) + '%', animationDelay: (i * -.29) + 's',
      animationDuration: (1.24 + (i % 5) * .21) + 's',
    }} />)}
  </div>
}
