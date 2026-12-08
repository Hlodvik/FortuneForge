import { useState, type CSSProperties, type KeyboardEvent } from 'react'
import { PHARAOH_ENGINE_GUIDE } from './engineGuide'
import { GUARDIANS } from './pharaoh'
import { PHARAOHS_ASCENT_SYMBOLS as symbols } from './symbols'
import { PHARAOHS_ASCENT_VISUALS as art } from './visuals'
import paylineDocument from './assets/rules/payline-layouts.json?raw'
import type { TombFunding } from './tomb'
import { describeTombCharge } from './tombPresentation'

const rules = PHARAOH_ENGINE_GUIDE
const layouts = (JSON.parse(paylineDocument) as { patterns: number[][] }).patterns
const paylines = rules.paylinePatternIds.map(id => ({ id, rows: layouts[id - 1] }))
const payingSymbols = new Set(['2', '3', '4', '5', '6', '7', 'ACE', 'POWER'])
const payoutEntries = symbols.guideEntries.filter(entry => payingSymbols.has(entry.symbol))
const passages = [
  { id: 'coin', title: 'The coin chamber', short: 'Coins', image: art.coinRoom, number: '2× · 3× · 4×',
    lead: 'A direct addition to your room prizes.',
    detail: 'The chamber awards 2×, 3× or 4× your expedition stake. Its treasure also benefits from every complete relic set you collect.' },
  { id: 'relic', title: 'The relic chamber', short: 'Relics', image: art.relicRoom, number: '1× + a relic',
    lead: 'Find the missing piece of a powerful set.',
    detail: 'The chamber awards 1× your expedition stake and the sun, moon or serpent shown on its door. Complete sets multiply all your room prizes.' },
  { id: 'key', title: 'The key chamber', short: 'Keys', image: art.keyRoom, number: '1× + a key',
    lead: 'A step toward the pharaoh’s resting place.',
    detail: 'The chamber awards 1× your expedition stake and a key. Your third key opens the sarcophagus finale immediately.' },
] as const

function PaylineDrawing({ rows, compact = false, count = 5, wild = false }: { rows: readonly number[]; compact?: boolean; count?: number; wild?: boolean }) {
  const coordinates = rows.slice(0, count).map((row, column) => `${column * 100 + 50},${row * 80 + 40}`).join(' ')
  return <svg viewBox="0 0 500 320" className="pharaoh-guide__payline-drawing" aria-hidden="true">
    {Array.from({ length: 20 }, (_, index) => <rect key={index} x={(index % 5) * 100 + 4} y={Math.floor(index / 5) * 80 + 4} width="92" height="72" rx="9" fill="#0b282c" stroke="#b79b5a22" />)}
    <polyline points={coordinates} fill="none" stroke="#ecc679" strokeWidth={compact ? 10 : 5} strokeLinecap="round" strokeLinejoin="round" />
    {rows.slice(0, count).map((row, column) => compact ? <circle key={column} cx={column * 100 + 50} cy={row * 80 + 40} r="15" fill="#fff0b1" />
      : <g key={column}><image href={wild && column === 2 ? art.wild : art.ankh} x={column * 100 + 19} y={row * 80 + 9} width="62" height="62" />{wild && column === 2 && <text x="250" y={row * 80 + 74} textAnchor="middle" fill="#fff1b1" fontSize="12" fontWeight="800">WILD</text>}</g>)}
  </svg>
}

export type PharaohHelpProps = { onClose: () => void; funding?: TombFunding }

export function PharaohHelp({ onClose, funding }: PharaohHelpProps) {
  const [passageId, setPassageId] = useState<typeof passages[number]['id']>('coin')
  const [relicSets, setRelicSets] = useState(1)
  const [paylineIndex, setPaylineIndex] = useState(0)
  const [lineExample, setLineExample] = useState<'five' | 'four' | 'wild'>('five')
  const [scarabExample, setScarabExample] = useState<'bend' | 'diagonal'>('bend')
  const passage = passages.find(entry => entry.id === passageId)!
  const selectedLine = paylines[paylineIndex]
  const scarabCells = scarabExample === 'bend' ? [6, 7, 12] : [6, 12, 18]
  const charge = describeTombCharge(funding, rules.pointValueInCents)
  const savedSigils = funding?.chargePerPaidSpin !== undefined && !charge
  function changePassageWithKeyboard(event: KeyboardEvent<HTMLDivElement>) {
    const current = passages.findIndex(entry => entry.id === passageId)
    const next = event.key === 'ArrowRight' ? (current + 1) % passages.length
      : event.key === 'ArrowLeft' ? (current + passages.length - 1) % passages.length
        : event.key === 'Home' ? 0 : event.key === 'End' ? passages.length - 1 : null
    if (next === null) return
    event.preventDefault()
    setPassageId(passages[next].id)
    event.currentTarget.querySelectorAll<HTMLButtonElement>('[role="tab"]')[next]?.focus()
  }

  return <article className="pharaoh-guide">
    <header className="pharaoh-guide__masthead" style={{ '--guide-temple': `url("${art.backdrop}")` } as CSSProperties}>
      <div className="pharaoh-guide__masthead-bar"><span>Fortune Forge · An explorer’s guide</span></div>
      <img className="pharaoh-guide__wordmark" src={art.wordmark} alt="Pharaoh’s Ascent" width="960" height="200" />
      <p>Some riches are matched.<br /><em>Others are discovered.</em></p>
      <a className="pharaoh-guide__begin" href="#pharaoh-guide-tomb">Step inside the pyramid <span aria-hidden="true">↓</span></a>
    </header>
    <nav className="pharaoh-guide__navigation" aria-label="Pharaoh guide chapters"><a href="#pharaoh-guide-tomb">The Sealed Tomb</a><a href="#pharaoh-guide-passages">Choose a passage</a><a href="#pharaoh-guide-relics">Relics & keys</a><a href="#pharaoh-guide-guardians">Guardians</a><a href="#pharaoh-guide-reels">Reel wins</a></nav>
    <div className="pharaoh-guide__story">
      <section className="pharaoh-guide__scene pharaoh-guide__scene--entrance" id="pharaoh-guide-tomb" aria-labelledby="pharaoh-guide-tomb-title">
        <figure className="pharaoh-guide__entrance-art">
          <div className="pharaoh-guide__halo" aria-hidden="true" />
          <img src={art.gate} alt="A golden pyramid gate opens onto a turquoise-lit passage" />
          {funding && (charge ? <div className="pharaoh-guide__charge">
            <strong>{funding.requiredSigils} charge</strong>
            <progress aria-label="Full expedition charge" value={funding.requiredSigils} max={funding.requiredSigils} />
          </div> : <div className="pharaoh-guide__sigils" aria-hidden="true">
            {Array.from({ length: funding.requiredSigils }, (_, index) => <span key={index}><img src={art.trail} alt="" /><small>{index + 1}</small></span>)}
          </div>)}
          <figcaption>{charge?.chargeRule ?? (savedSigils ? 'Each paid spin adds one saved sigil.' :
            funding?.minimumScarabs ? `${funding.minimumScarabs}+ red scarabs on a paid spin earns one sigil.` : 'Fill the expedition meter to earn a ticket.')}</figcaption>
        </figure>
        <div className="pharaoh-guide__copy">
          <span className="pharaoh-guide__overline">01 · A second adventure</span>
          <h2 id="pharaoh-guide-tomb-title">Unlock<br />The Sealed Tomb.</h2>
          {charge && funding ? <>
            <p>Fill the meter to <strong>{funding.requiredSigils} charge</strong> for an expedition ticket.</p>
            <p>{charge.stakeRule}</p>
          </> : funding ? <>
            <p>{savedSigils ? 'Every paid spin helps finish your saved ticket.' : funding.minimumScarabs
              ? <>Land <strong>{funding.minimumScarabs} or more red scarabs anywhere</strong> on a paid spin to earn a sigil.</>
              : 'Qualifying red scarabs on a paid spin earn a sigil.'} {funding.requiredSigils} sigils unlock an expedition.</p>
            <p>Your expedition stake is the average wager that funded those sigils. New funded averages round down to whole points.</p>
          </> : <p>The map shows how to fill your expedition meter. A full meter unlocks a ticket and sets your expedition stake from the paid bets that funded it.</p>}
          <p>Finish any earned reel spins, then enter the tomb with <strong>no new wager</strong>.</p>
          <p className="pharaoh-guide__whisper">Unused progress, unlocked expeditions and your current journey stay saved.</p>
        </div>
      </section>
      <section className="pharaoh-guide__guarantee" aria-label="Every expedition starts with five times its funded stake secured"><div className="pharaoh-guide__guarantee-coin"><img src={art.coin} alt="" /><strong>5×</strong></div><div><span className="pharaoh-guide__overline">Before the first door opens</span><h2>Treasure already secured.</h2><p>Every expedition begins with <strong>5× its stake</strong> banked and six torches to explore. Every room adds a reward. There are no losing rooms.</p></div><div className="pharaoh-guide__torches" aria-label="Six torches">{Array.from({ length: 6 }, (_, index) => <span key={index}><i aria-hidden="true" /><small>{index + 1}</small></span>)}</div></section>
      <section className="pharaoh-guide__passages" id="pharaoh-guide-passages" aria-labelledby="pharaoh-guide-passages-title">
        <div className="pharaoh-guide__section-heading"><span className="pharaoh-guide__overline">02 · One torch. One choice.</span><h2 id="pharaoh-guide-passages-title">Which passage will you take?</h2><p>Each turn offers three marked doors. Inspect the passage types below to learn what they add.</p></div>
        <div className="pharaoh-guide__passage-scene"><div className="pharaoh-guide__passage-tabs" role="tablist" aria-label="Inspect the three tomb passage types" onKeyDown={changePassageWithKeyboard}>{passages.map(entry => <button key={entry.id} type="button" role="tab" tabIndex={entry.id === passageId ? 0 : -1} aria-selected={entry.id === passageId} aria-controls="pharaoh-guide-passage-description" id={`pharaoh-guide-passage-${entry.id}`} onClick={() => setPassageId(entry.id)}><span>{entry.short}</span><small>{entry.number}</small></button>)}</div><figure className="pharaoh-guide__passage-art"><div className="pharaoh-guide__halo" aria-hidden="true" /><img src={passage.image} alt={passage.title} /></figure><div className="pharaoh-guide__passage-description" id="pharaoh-guide-passage-description" role="tabpanel" aria-labelledby={`pharaoh-guide-passage-${passage.id}`}><span className="pharaoh-guide__overline">{passage.short} passage</span><h3>{passage.title}</h3><strong className="pharaoh-guide__passage-value">{passage.number}</strong><p>{passage.lead}</p><p>{passage.detail}</p><small>Each opened room uses one torch. All expedition multipliers use its funded stake.</small></div></div>
      </section>
      <section className="pharaoh-guide__scene pharaoh-guide__scene--reverse" id="pharaoh-guide-relics" aria-labelledby="pharaoh-guide-relics-title">
        <div className="pharaoh-guide__relic-lesson"><div className="pharaoh-guide__relic-ring" aria-label="A sun, moon and serpent form one complete relic set"><span><img src={art.sun} alt="Sun relic" /><small>Sun</small></span><span><i className="pharaoh-guide__moon" aria-hidden="true" /><small>Moon</small></span><span><img src={art.wadjet} alt="Serpent relic" /><small>Serpent</small></span></div><div className="pharaoh-guide__set-selector" role="group" aria-label="Inspect the relic set multiplier">{[0, 1, 2].map(sets => <button key={sets} type="button" aria-pressed={sets === relicSets} onClick={() => setRelicSets(sets)}>{sets === 0 ? 'No full set' : `${sets} full ${sets === 1 ? 'set' : 'sets'}`}</button>)}</div><div className="pharaoh-guide__multiplier" aria-live="polite"><span>All room prizes</span><strong>{relicSets + 1}×</strong><small>{relicSets === 0 ? 'Find one of each relic to raise this.' : 'Including rooms already opened.'}</small></div><div className="pharaoh-guide__bank-example"><small>Illustrated example · 6× in room prizes</small><p><b>5×</b> base + <b>6× × {relicSets + 1}</b> rooms = <strong>{5 + 6 * (relicSets + 1)}×</strong> secured</p></div></div>
        <div className="pharaoh-guide__copy"><span className="pharaoh-guide__overline">03 · More than the sum</span><h2 id="pharaoh-guide-relics-title">Restore a set.<br />Raise the reward.</h2><p>One sun, one moon and one serpent <strong>double all your room prizes</strong>, including rooms already opened.</p><p>A second complete trio raises that room multiplier to 3×. The initial 5× and the sarcophagus reward are unaffected.</p><p className="pharaoh-guide__whisper">Look at the relic on each offered door. A missing piece can be more useful than another duplicate.</p></div>
      </section>
      <section className="pharaoh-guide__scene pharaoh-guide__scene--sarcophagus" aria-labelledby="pharaoh-guide-finale-title"><figure className="pharaoh-guide__sarcophagus"><img src={art.sarcophagus} alt="An ornate golden sarcophagus behind a carved tomb arch" /><div className="pharaoh-guide__keys" aria-label="Three keys open the finale">{[1, 2, 3].map(key => <span key={key}><svg aria-hidden="true" viewBox="0 0 64 64"><circle cx="21" cy="20" r="11" /><path d="M29 28 52 51m-8-8 7-7m-1 13 7-7" /></svg><small>Key {key}</small></span>)}</div></figure><div className="pharaoh-guide__copy"><span className="pharaoh-guide__overline">04 · The resting place</span><h2 id="pharaoh-guide-finale-title">Three keys.<br />One final discovery.</h2><p>Your third key opens the sarcophagus finale immediately. Reveal an additional <strong>8×, 12× or 20×</strong> your expedition stake, then collect the journey’s complete reward.</p><p>Without three keys, your sixth room ends the expedition. You can also choose <strong>Collect</strong> while exploring to finish with everything secured so far.</p><div className="pharaoh-guide__reward-equation"><span><b>5×</b> secured base</span><i>+</i><span><b>Room prizes</b> × relic multiplier</span><i>+</i><span><b>Finale</b> if unlocked</span></div><p className="pharaoh-guide__whisper">The expedition reward is credited when the journey ends. No extra wager is charged for entering, choosing rooms or collecting.</p></div></section>
      <section className="pharaoh-guide__guardians" id="pharaoh-guide-guardians" aria-labelledby="pharaoh-guide-guardians-title"><div className="pharaoh-guide__section-heading"><span className="pharaoh-guide__overline">05 · Powers beneath the stone</span><h2 id="pharaoh-guide-guardians-title">Four guardians. Four gifts.</h2><p>Collect {rules.collectionTarget} matching seals to awaken a guardian for {rules.collectionAwardedSpins} enhanced Tomb Spins.<br />Their locked wager comes from the completed collection’s average funded stake.</p></div><div className="pharaoh-guide__guardian-procession">{GUARDIANS.map(guardian => <section key={guardian.id} style={{ '--guardian-tint': guardian.color } as CSSProperties}><img src={guardian.image} alt="" /><h3>{guardian.name}</h3><p>{guardian.effect}</p></section>)}</div><div className="pharaoh-guide__blessings"><section><img src={art.gate} alt="Pyramid gate scatter" /><div><h3>The gates open</h3><p>{rules.scatterRequiredSymbols} gates anywhere award {rules.scatterAwardedSpins} Tomb Spins. Earned reel spins use their locked wager with no additional charge. These spins do not fill the expedition meter.</p></div></section><section><img src={art.sunfire} alt="Sunfire crystal" /><div><h3>A full Sunfire blessing</h3><p>Crystals build Sunfire. Each quarter mark improves guardian-seal appearance. At a steady bet, full Sunfire pays 1.5× on the next paying reel spin and completes the nearest guardian collection, then resets.</p><p>The bonus and improved seal chances keep the value of the wagers that filled the meter. The bonus uses the lower of your current bet and the average bet that filled the meter. Fractional point bonuses round down.</p></div></section></div></section>
      <section className="pharaoh-guide__scene pharaoh-guide__scene--scarabs" aria-labelledby="pharaoh-guide-scarabs-title"><div className="pharaoh-guide__scarab-lesson"><div className="pharaoh-guide__scarab-map" aria-label={scarabExample === 'bend' ? 'Three red scarabs joined by their edges form a bent trail' : 'Three red scarabs touching only at corners do not form a trail'}>{Array.from({ length: 20 }, (_, index) => <span key={index} data-found={scarabCells.includes(index) || undefined}>{scarabCells.includes(index) && <img src={art.trail} alt="" />}</span>)}</div><div className="pharaoh-guide__example-controls" role="group" aria-label="Inspect scarab connections"><button type="button" aria-pressed={scarabExample === 'bend'} onClick={() => setScarabExample('bend')}>Bending trail</button><button type="button" aria-pressed={scarabExample === 'diagonal'} onClick={() => setScarabExample('diagonal')}>Diagonal corners</button></div><p className="pharaoh-guide__example-caption" aria-live="polite">{scarabExample === 'bend' ? 'Connected edges: this group earns one trail reward.' : 'Corners alone: these scarabs do not earn a trail reward.'}</p></div><div className="pharaoh-guide__copy"><span className="pharaoh-guide__overline">06 · Follow the red scarabs</span><h2 id="pharaoh-guide-scarabs-title">A trail can turn.<br />It cannot jump.</h2><p>Groups of at least three red scarabs touching <strong>edge to edge</strong> pay once per connected group. Diagonal corners do not connect.</p><div className="pharaoh-guide__trail-values"><span><small>3 scarabs</small><strong>3×</strong></span><span><small>4 scarabs</small><strong>5×</strong></span><span><small>5+ scarabs</small><strong>8×</strong></span></div><p className="pharaoh-guide__whisper">Trail multipliers apply to the reel wager and are credited in whole points. The blue winged scarab is an ordinary payline symbol.</p></div></section>
      <section className="pharaoh-guide__reels" id="pharaoh-guide-reels" aria-labelledby="pharaoh-guide-reels-title"><div className="pharaoh-guide__section-heading"><span className="pharaoh-guide__overline">07 · Read the reels</span><h2 id="pharaoh-guide-reels-title">Trace a path to a reel win.</h2><p>Five reels. {paylines.length} active patterns. One set of symbol values.</p></div><div className="pharaoh-guide__payline-explorer"><div className="pharaoh-guide__payline-stage"><PaylineDrawing rows={selectedLine.rows} count={lineExample === 'four' ? 4 : 5} wild={lineExample === 'wild'} /><div className="pharaoh-guide__payline-pager"><button type="button" aria-label="Previous payline pattern" onClick={() => setPaylineIndex(index => (index + paylines.length - 1) % paylines.length)}>←</button><span>Pattern <strong>{selectedLine.id}</strong> of {paylines.length}</span><button type="button" aria-label="Next payline pattern" onClick={() => setPaylineIndex(index => (index + 1) % paylines.length)}>→</button></div></div><div className="pharaoh-guide__payline-lesson"><div className="pharaoh-guide__example-controls" role="group" aria-label="Inspect reel win examples"><button type="button" aria-pressed={lineExample === 'five'} onClick={() => setLineExample('five')}>Five symbols</button><button type="button" aria-pressed={lineExample === 'four'} onClick={() => setLineExample('four')}>Four symbols</button><button type="button" aria-pressed={lineExample === 'wild'} onClick={() => setLineExample('wild')}>With a wild</button></div><h3>{lineExample === 'four' ? 'Four use the three-symbol rate.' : lineExample === 'wild' ? 'A wild completes five.' : 'Follow the whole golden path.'}</h3><p>{lineExample === 'four' ? 'Ordinary four-symbol runs at either edge pay the three-symbol rate. Four natural wilds do not pay, and wilds cannot substitute in a four-symbol run.' : lineExample === 'wild' ? 'The pharaoh wild substitutes only when completing a five-symbol payline. It can also pay naturally for three or five wild symbols.' : 'Five matching symbols pay on any of these active patterns. Three-symbol runs begin at the left edge and follow an eligible straight or diagonal segment.'}</p><small>Select a pattern to trace its winning path.</small></div></div><details className="pharaoh-guide__shape-gallery"><summary>See all {paylines.length} five-symbol payline shapes</summary><div>{paylines.map((line, index) => <button key={line.id} type="button" aria-pressed={index === paylineIndex} aria-label={`Inspect payline ${line.id}`} onClick={() => { setPaylineIndex(index); setLineExample('five') }}><PaylineDrawing rows={line.rows} compact /><span>{line.id}</span></button>)}</div></details><div className="pharaoh-guide__paytable-heading"><h3>The reel symbols</h3><p>These multipliers apply directly to your reel wager.</p></div><div className="pharaoh-guide__paytable"><table><thead><tr><th scope="col">Symbol</th><th scope="col">3–4 matches</th><th scope="col">5 matches</th></tr></thead><tbody>{payoutEntries.map(entry => <tr key={entry.symbol}><th scope="row"><img src={symbols.definitions[entry.symbol]?.image} alt="" /><span>{symbols.definitions[entry.symbol]?.label}{entry.symbol === 'ACE' && <small>3 wilds pay; 4 wilds do not</small>}</span></th><td>{entry.firstValue}</td><td>{entry.secondValue}</td></tr>)}</tbody></table></div><p className="pharaoh-guide__rounding">Each paying match is credited in whole points. New funded averages and fractional Sunfire bonuses round down. One point is R{(rules.pointValueInCents / 100).toFixed(2)}. Three natural cobra sun disks award 1 special point; five award 2; four award none. Eight special points activate a boost that reduces common symbols for the next spin.</p></section>
      <footer className="pharaoh-guide__ending"><img src={art.eye} alt="" /><span className="pharaoh-guide__overline">The temple remembers your journey</span><h2>Your next discovery awaits.</h2><p>Choose your wager, watch the reels,<br />and follow the scarabs beyond the golden gates.</p><button type="button" onClick={onClose}>Enter the temple <span aria-hidden="true">→</span></button><a href="#pharaoh-guide-tomb">Back to the beginning ↑</a></footer>
    </div>
  </article>
}
