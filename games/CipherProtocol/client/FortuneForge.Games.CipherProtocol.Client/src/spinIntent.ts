export type SpinIntentState = {
  accountId: string | null
  ready: boolean
  busy: boolean
  blocked: boolean
  error: boolean
  enabled: boolean
  pendingRecovery: boolean
  bonus: boolean
  reducedMotion: boolean
}
export type SpinIntentSource = 'manual' | 'queued' | 'bonus'
type IntentTimer = ReturnType<typeof setTimeout>
export type SpinIntentPorts = {
  read: () => SpinIntentState
  start: (source: SpinIntentSource) => void
  changed: (queued: boolean) => void
  timers?: { setTimeout: (callback: () => void, delayMs: number) => IntentTimer; clearTimeout: (timer: IntentTimer) => void }
}

/** One account-bound intent and one scheduler own both queued input and bonus continuation. */
export function createSpinIntentQueue(ports: SpinIntentPorts) {
  const timers = ports.timers ?? { setTimeout: (callback: () => void, delay: number) => setTimeout(callback, delay), clearTimeout: (timer: IntentTimer) => clearTimeout(timer) }
  let queuedFor: string | null = null, timer: IntentTimer | undefined, generation = 0
  const cancelTimer = () => { generation++; if (timer !== undefined) timers.clearTimeout(timer); timer = undefined }
  const clearIntent = () => { if (queuedFor !== null) { queuedFor = null; ports.changed(false) } }
  const canStart = (state: SpinIntentState) => !!state.accountId && state.ready && !state.busy && !state.blocked && (state.enabled || state.pendingRecovery)
  const clear = () => { cancelTimer(); clearIntent() }
  return {
    get pending() { return queuedFor !== null },
    request() {
      const state = ports.read()
      if (!state.accountId || !state.ready || state.blocked) return
      if (queuedFor && queuedFor !== state.accountId) clearIntent()
      if (state.busy) {
        if (!queuedFor) { queuedFor = state.accountId; ports.changed(true) }
        return
      }
      if (!canStart(state)) return
      clear(); ports.start('manual')
    },
    refresh() {
      cancelTimer()
      const state = ports.read()
      if (queuedFor && queuedFor !== state.accountId) clearIntent()
      if (!canStart(state) || state.error) return
      const source: SpinIntentSource | undefined = queuedFor ? 'queued' : state.bonus ? 'bonus' : undefined
      if (!source) return
      const expectedAccount = state.accountId, expectedGeneration = generation
      timer = timers.setTimeout(() => {
        if (generation !== expectedGeneration) return
        timer = undefined
        const latest = ports.read()
        if (latest.accountId !== expectedAccount || !canStart(latest) || latest.error) return
        if (source === 'queued' && queuedFor !== expectedAccount || source === 'bonus' && !latest.bonus) return
        clearIntent() // Consume before admission; repeated input cannot turn one timer into two rounds.
        ports.start(source)
      }, source === 'queued' ? 0 : state.reducedMotion ? 600 : 1_000)
    },
    cancelScheduled: cancelTimer,
    clear,
  }
}
