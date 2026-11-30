import { useEffect, useId, useMemo, useRef, useState, type KeyboardEvent } from 'react'
import { formatMoneyCents as money } from './formatMoney.js'
import './WagerControl.css'

export function WagerControl({ value, allowedAmounts, disabled, locked, onChange }: {
  value: number
  allowedAmounts: readonly number[]
  disabled: boolean
  locked: boolean
  onChange: (amountCents: number) => void
}) {
  const amounts = useMemo(() => [...new Set(allowedAmounts)].sort((a, b) => a - b), [allowedAmounts])
  const index = amounts.indexOf(value)
  const [open, setOpen] = useState(false)
  const [active, setActive] = useState(0)
  const root = useRef<HTMLDivElement>(null)
  const trigger = useRef<HTMLButtonElement>(null)
  const options = useRef<(HTMLButtonElement | null)[]>([])
  const id = useId()
  const showing = open && !disabled && index >= 0
  useEffect(() => { if (disabled) setOpen(false) }, [disabled])
  useEffect(() => {
    if (!showing) return
    options.current[active]?.focus()
    const outside = (event: PointerEvent) => { if (!root.current?.contains(event.target as Node)) setOpen(false) }
    document.addEventListener('pointerdown', outside)
    return () => document.removeEventListener('pointerdown', outside)
  }, [showing, active])
  const close = () => { setOpen(false); trigger.current?.focus() }
  const choose = (amount: number) => { if (!disabled && amounts.includes(amount)) { onChange(amount); close() } }
  const step = (direction: number) => { const next = amounts[index + direction]; if (!disabled && index >= 0 && next !== undefined) onChange(next) }
  const keys = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key === 'Escape' && showing) { event.preventDefault(); event.stopPropagation(); close(); return }
    if (!showing || !['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) return
    event.preventDefault(); event.stopPropagation()
    setActive(current => event.key === 'Home' ? 0 : event.key === 'End' ? amounts.length - 1 : (current + (event.key === 'ArrowDown' ? 1 : -1) + amounts.length) % amounts.length)
  }
  return <div ref={root} className="cp-wager" role="group" aria-label={locked ? 'Locked wager' : 'Wager'} onKeyDown={keys}
    onBlur={event => { if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setOpen(false) }}>
    <span aria-hidden="true">{locked ? 'Locked wager' : 'Wager'}</span>
    <div className="cp-wager-stepper">
      <button type="button" className="cp-wager-step" aria-label="Decrease wager" disabled={disabled || index <= 0} onClick={() => step(-1)}><svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M6 12H18" /></svg></button>
      <button ref={trigger} type="button" className="cp-wager-value" aria-label={`Choose wager, ${index >= 0 ? money(value) : 'unavailable'}`} aria-haspopup="listbox" aria-expanded={showing} aria-controls={showing ? id : undefined}
        disabled={disabled || index < 0} title={locked ? 'Wager locked for this bonus' : 'Choose wager'} onClick={() => { setActive(Math.max(0, index)); setOpen(current => !current) }}
        onKeyDown={event => { if (!showing && ['ArrowDown', 'ArrowUp'].includes(event.key)) { event.preventDefault(); event.stopPropagation(); setActive(event.key === 'ArrowUp' ? amounts.length - 1 : Math.max(0, index)); setOpen(true) } }}>
        <strong>{index >= 0 ? money(value) : '—'}</strong><svg className="cp-wager-chevron" viewBox="0 0 16 16" aria-hidden="true" focusable="false"><path d="M4 6L8 10 12 6" /></svg>
      </button>
      <button type="button" className="cp-wager-step" aria-label="Increase wager" disabled={disabled || index < 0 || index >= amounts.length - 1} onClick={() => step(1)}><svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M6 12H18M12 6V18" /></svg></button>
    </div>
    {showing && <div id={id} className="cp-wager-menu" role="listbox" aria-label="Wager amounts">{amounts.map((amount, i) =>
      <button key={amount} ref={element => { options.current[i] = element }} type="button" role="option" aria-selected={amount === value} tabIndex={i === active ? 0 : -1} onFocus={() => setActive(i)} onClick={() => choose(amount)}>
        {money(amount)}{amount === value && <svg viewBox="0 0 20 20" aria-hidden="true" focusable="false"><path d="M4 10L8 14 16 6" /></svg>}
      </button>)}</div>}
  </div>
}
