import { useLayoutEffect, useRef } from 'react'

/** Size the actual board inside its allotted screen area, including a host header. */
export function useOlympusLayout(expanded: boolean) {
  const gameRef = useRef<HTMLDivElement>(null)
  const stageRef = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    const game = gameRef.current, stage = stageRef.current
    if (!game || !stage) return
    const measure = () => {
      const viewport = window.visualViewport?.height ?? window.innerHeight
      const top = Math.max(0, game.getBoundingClientRect().top + window.scrollY)
      const height = `${Math.max(1, Math.floor(viewport - top))}px`
      if (game.style.getPropertyValue('--olympus-viewport-height') !== height)
        game.style.setProperty('--olympus-viewport-height', height)
      const gameStyle = getComputedStyle(game)
      const ratio = parseFloat(gameStyle.getPropertyValue('--olympus-board-ratio')) || (expanded ? 1.15 : 1.5)
      // CSS reserves the deck height. Measuring its width-dependent padding here
      // creates a feedback loop that alternates the cabinet between adjacent sizes.
      const controlsHeight = parseFloat(gameStyle.getPropertyValue('--olympus-controls-height')) || 0
      const padding = getComputedStyle(stage)
      const availableWidth = stage.clientWidth - (parseFloat(padding.paddingLeft) || 0) - (parseFloat(padding.paddingRight) || 0)
      const availableHeight = stage.clientHeight - (parseFloat(padding.paddingTop) || 0) - (parseFloat(padding.paddingBottom) || 0)
        - controlsHeight
      const width = Math.floor(Math.min(availableWidth, availableHeight * ratio))
      if (width > 0) {
        game.style.setProperty('--olympus-board-width', `${width}px`)
        game.style.setProperty('--olympus-board-height', `${width / ratio}px`)
        game.style.setProperty('--olympus-cabinet-height', `${width / ratio + controlsHeight}px`)
      }
    }
    measure()
    const observer = typeof ResizeObserver === 'function' ? new ResizeObserver(measure) : null
    observer?.observe(stage)
    window.addEventListener('resize', measure)
    window.visualViewport?.addEventListener('resize', measure)
    return () => {
      observer?.disconnect()
      window.removeEventListener('resize', measure)
      window.visualViewport?.removeEventListener('resize', measure)
    }
  }, [expanded])
  return { gameRef, stageRef }
}
