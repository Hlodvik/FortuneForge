import { useEffect, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { EFFECT_ATLASES, type EffectAtlas, type EffectId } from '../../client/FortuneForge.Games.CipherProtocol.Client/src/effects/atlasRegistry.js'
import { FrameSprite } from '../../client/FortuneForge.Games.CipherProtocol.Client/src/effects/FrameSprite.js'
import { atlasFramePosition, layeredPlaybackDurationMs } from '../../client/FortuneForge.Games.CipherProtocol.Client/src/effects/framePlayback.js'
import './styles.css'
import { AudioReview } from './AudioReview.js'

function AtlasCard({ id, atlas }: { id: EffectId; atlas: EffectAtlas }) {
  const [iteration, setIteration] = useState(0)
  const [reduced, setReduced] = useState(false)
  const previewAspect = atlas.previewAspectRatio ?? atlas.aspectRatio
  useEffect(() => {
    const timer = setInterval(() => setIteration(current => current + 1), layeredPlaybackDurationMs(atlas) + 600)
    return () => clearInterval(timer)
  }, [atlas])
  return <article className="atlas-card"><header><h2>{id}</h2><p>{atlas.frameCount} frames · {atlas.columns} × {atlas.rows} · {Number(atlas.fps.toFixed(2))} fps · {atlas.sampled ? 'Sampled original motion' : 'Original native-still counterpart'}</p></header>
    <div className="atlas-stage" style={{ aspectRatio: previewAspect, width: `min(100%, ${Math.min(320, 350 * previewAspect)}px)` }}><FrameSprite key={`${iteration}:${reduced}`} effect={id} reducedMotion={reduced} /></div>
    <label><input type="checkbox" checked={reduced} onChange={event => setReduced(event.target.checked)} /> Reduced-motion poster</label>
    <div className="frame-grid">{Array.from({ length: atlas.frameCount }, (_, frame) => <figure key={frame}>
      <div style={{ aspectRatio: atlas.aspectRatio, backgroundImage: `url("${atlas.source}")`, backgroundSize: `${atlas.columns * 100}% ${atlas.rows * 100}%`, backgroundPosition: atlasFramePosition(atlas, frame) }} />
      <figcaption>{frame + 1}</figcaption>
    </figure>)}</div>
  </article>
}
function ArtReview() {
  const atlases = Object.entries(EFFECT_ATLASES) as [EffectId, EffectAtlas][]
  const unique = [...new Map(atlases.map(([, atlas]) => [atlas.source, atlas])).values()]
  const native = unique.filter(atlas => !atlas.sampled)
  return <main><header className="review-heading"><p>NIGHTWIRE / ORIGINAL ART</p><h1>Effect atlas review</h1><p>{native.length} native-reference families / {native.reduce((total, atlas) => total + atlas.frameCount, 0)} original stills · {unique.length - native.length} sampled motion sheets</p><span>This catalogue plays visual and sound assets only. It has no wagering, round state or gameplay outcomes.</span></header>
    <AudioReview />
    {!atlases.length && <p className="empty-review">Original atlases are being prepared. Registered assets will appear here.</p>}
    <div className="atlas-catalogue">{atlases.map(([id, atlas]) => <AtlasCard key={id} id={id} atlas={atlas} />)}</div>
  </main>
}
createRoot(document.getElementById('root')!).render(<ArtReview />)
