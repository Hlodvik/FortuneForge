import { useEffect, useMemo, useRef, useState } from 'react'
import { CIPHER_SOUNDS, createCipherAudio, type CipherSound } from '../../client/FortuneForge.Games.CipherProtocol.Client/src/audio.js'
import { preloadReferenceAudio, referenceAudioAssetStatus, REFERENCE_SILENT_CUES } from '../../client/FortuneForge.Games.CipherProtocol.Client/src/audio/referenceAssets.js'
import { referenceAudioDiagnostics } from '../../client/FortuneForge.Games.CipherProtocol.Client/src/audio/referenceVoiceBank.js'
import { RadioWinReaction } from '../../client/FortuneForge.Games.CipherProtocol.Client/src/reactions/RadioWinReaction.js'
import { RADIO_LINES, RADIO_REACTION_MS, type RadioWinReaction as RadioReaction, type RadioWinTier } from '../../client/FortuneForge.Games.CipherProtocol.Client/src/reactions/radioReaction.js'
import room from '../../client/FortuneForge.Games.CipherProtocol.Client/src/assets/backdrop.png?no-inline'

const silent: ReadonlySet<CipherSound> = new Set(REFERENCE_SILENT_CUES)
const auditionCues = CIPHER_SOUNDS.filter(sound => !silent.has(sound))

/** Sound assets only: no round state, wallet, wagers or gameplay fixtures. */
export function AudioReview() {
  const audio = useMemo(createCipherAudio, [])
  const generation = useRef(0)
  const [current, setCurrent] = useState<string>('Stopped')
  const [assets, setAssets] = useState(referenceAudioAssetStatus)
  const [decoded, setDecoded] = useState(referenceAudioDiagnostics)
  const [reaction, setReaction] = useState<RadioReaction | null>(null)
  useEffect(() => () => { generation.current++; audio.close() }, [audio])
  useEffect(() => { let mounted = true; void preloadReferenceAudio().then(() => { if (mounted) setAssets(referenceAudioAssetStatus()) }); return () => { mounted = false } }, [])
  useEffect(() => { if (current === 'Stopped') return; const timer = setInterval(() => setDecoded(referenceAudioDiagnostics()), 200); return () => clearInterval(timer) }, [current])
  const play = async (sound: CipherSound) => {
    const token = ++generation.current
    await audio.unlock()
    if (token !== generation.current) return
    audio.playSound(sound); setCurrent(sound); setAssets(referenceAudioAssetStatus())
    const tier = sound.startsWith('radio-') ? sound.slice(6) as RadioWinTier : undefined
    setReaction(tier ? { spinId: `asset-audition-${token}`, tier, text: RADIO_LINES[tier], durationMs: RADIO_REACTION_MS } : null)
  }
  return <section className="audio-review" aria-labelledby="audio-review-title">
    <header><div><h2 id="audio-review-title">Cabinet sound review</h2><p>{auditionCues.length} playable cue roles · {assets.reference} reference recordings recovered by REA + {assets.original} original radio voices.</p></div>
      <button type="button" className="audio-stop" onClick={() => { generation.current++; audio.stopPresentation(); setCurrent('Stopped'); setReaction(null); setDecoded(referenceAudioDiagnostics()) }}>Stop all sounds</button></header>
    <p className="audio-review-status" role="status">Last cue: {current}</p>
    <p className="audio-review-load" role="status">Recordings loaded: {assets.ready}/{assets.total}{assets.failed ? ` · ${assets.failed} unavailable` : ''}</p>
    {decoded.contexts > 0 && <p className="audio-review-decode">Browser decoded: {decoded.decoded} clips · {decoded.failed} failures{decoded.pending ? ` · ${decoded.pending} pending` : ''}</p>}
    <div style={{ position:'relative', width:'min(100%,1000px)', aspectRatio:'1672 / 941', margin:'14px auto', overflow:'hidden', background:`#061016 url("${room}") center/100% 100% no-repeat`, border:'1px solid #25494c' }}>
      <RadioWinReaction reaction={reaction} />
      <span style={{ position:'absolute', bottom:8, left:12, color:'#b7d6d5', font:'11px system-ui' }}>Original field-radio asset preview · no gameplay result</span>
    </div>
    <div className="audio-review-grid">{auditionCues.map(sound => <button key={sound} type="button" onClick={() => { void play(sound) }}>{sound.replaceAll('-', ' ')}</button>)}</div>
  </section>
}
