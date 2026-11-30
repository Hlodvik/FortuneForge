import { useEffect, useState } from 'react'

/** A cancellable display-only clock; a new presentation identity starts at zero. */
export function usePresentationClock(identity: unknown, endMs: number, stopped: boolean) {
  const [clock, setClock] = useState({ identity, elapsed: 0 })
  useEffect(() => {
    if (stopped) return
    const started = performance.now()
    let frame = 0
    const tick = (now: number) => {
      const elapsed = Math.min(endMs, Math.max(0, now - started))
      setClock({ identity, elapsed })
      if (elapsed < endMs) frame = requestAnimationFrame(tick)
    }
    frame = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(frame)
  }, [identity, endMs, stopped])
  return clock.identity === identity ? clock.elapsed : 0
}
