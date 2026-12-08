import { useSlotDialog } from '@fortuneforge/slot-client-core'
import { GODS_OF_OLYMPUS_SYMBOLS as symbols } from './symbols'
import { olympusPatrons, type OlympusCouncilRules, type OlympusDivineState, type OlympusGod } from './divine'
import { OlympusOrbIndicator } from './OlympusOrbIndicator'
import { OLYMPUS_PATRON_ART } from './olympusPatronArt'
import { OlympusPatronCard } from './OlympusPatronCard'

const money = (points: number) => new Intl.NumberFormat('en-ZA', { style: 'currency', currency: 'ZAR' }).format(points * .25)
const art = (symbol: string) => symbols.definitions[symbol]?.image

export function OlympusProgressSeal({ state, rules, onOpen, disabled }: {
  state?: OlympusDivineState; rules: OlympusCouncilRules; onOpen: () => void; disabled: boolean
}) {
  const fraction = Math.max(0, Math.min(1, (state?.charge ?? 0) / rules.chargeTarget))
  return <button type="button" className="olympus-progress-seal" onClick={onOpen} disabled={disabled}
    aria-label={state?.remaining ? `Open Council, ${state.remaining} free spins remaining` : `Open Council, ${state?.charge ?? 0} of ${rules.chargeTarget} sparks`}>
    <OlympusOrbIndicator label={state?.remaining ? 'COUNCIL SPINS' : 'DIVINE SPARKS'} charged charge={state?.remaining ? 1 : fraction}>
      <strong>{state?.remaining ? state.remaining : state?.charge ?? 0}</strong>
      {!state?.remaining && <small>/{rules.chargeTarget}</small>}
    </OlympusOrbIndicator>
  </button>
}

export function OlympusCouncilDialog({ open, choosing = false, onClose, children }: {
  open: boolean; choosing?: boolean; onClose: () => void; children: React.ReactNode
}) {
  const panel = useSlotDialog(open, onClose)
  if (!open) return null
  return <div className={`olympus-council-dialog ${choosing ? 'olympus-council-dialog--choosing' : ''}`} onMouseDown={event => { if (event.target === event.currentTarget) onClose() }}>
    <section ref={panel} role="dialog" aria-modal="true" aria-label="Olympian Council" tabIndex={-1}>
      <button type="button" className="olympus-council-dialog__close" aria-label="Close Council" onClick={onClose}>×</button>
      {children}
    </section>
  </div>
}

export function OlympusCouncil({ state, rules, selected, disabled, onChoose }: {
  state?: OlympusDivineState; rules: OlympusCouncilRules; selected: OlympusGod | null; disabled: boolean; onChoose: (god: OlympusGod) => void
}) {
  const choosing = Boolean(state?.remaining && !state.god)
  return <section className={`olympus-council ${state?.remaining ? 'olympus-council--active' : ''}`} aria-label="Olympian Council">
    <div className="olympus-council__charge">
      <img src={art('FREE')} alt="" />
      <div><p className="olympus-council__eyebrow">The gods are watching</p>
        <h2>{state?.remaining ? 'The Olympian Council' : 'Awaken the Council'}</h2>
        <p>{state?.remaining ? `${state.remaining} free spins · ${state.multiplier}× growing multiplier · ${money(state.awardedPoints)} won`
          : `Every paid spin earns one divine spark. ${state?.charge ?? 0} / ${rules.chargeTarget}`}</p>
      </div><strong className="olympus-council__number">{state?.remaining ? `${state.multiplier}×` : rules.initialSpins}<small>{state?.remaining ? 'BONUS POWER' : 'FREE SPINS'}</small></strong>
    </div>
    {choosing && <p className="olympus-council__invitation">Choose your patron, then spin to seal your allegiance. Your patron stays with you throughout this Council.</p>}
    <div className="olympus-council__patrons">{olympusPatrons(state).map(patron => <OlympusPatronCard key={patron.id} patron={patron}
      selected={(state?.god ?? selected) === patron.id} disabled={disabled || !choosing} onChoose={() => onChoose(patron.id)} />)}</div>
    <p className="olympus-council__promise">{choosing ? `${rules.initialSpins} free spins. Patron powers every ${rules.powerInterval} spins, starting on spin 1. A growing multiplier up to ${rules.multiplierCap}×.`
      : `Four eagle scatters also open the Council. Three scatters during the bonus award five more spins, up to ${rules.maximumSpins} in total.`}
      <br />The Council pays at least {rules.promiseMultiplier}× its locked wager across the whole bonus.</p>
  </section>
}

export function OlympusGuide({ rules, state }: { rules?: OlympusCouncilRules; state?: OlympusDivineState }) {
  if (!rules) return <p>Connect to the Olympus server to load the current Council rules.</p>
  return <article className="olympus-guide">
    <div className="olympus-guide__hero"><img src={art('FREE')} alt="Golden eagle scatter" />
      <div><p>From mortal tributes to divine power</p><h2>Earn your place<br />among the gods.</h2><p>Win anywhere. Awaken the Council. Choose who rules your bonus.</p></div></div>
    <section className="olympus-guide__tumbles"><div><span className="olympus-guide__chapter">I · THE TRIBUTE</span><h3>Eight anywhere.</h3>
      <p>Eight matching symbols across the six-column, five-row board pay together. Base-game awards start at half your wager before multipliers; Council spins use higher symbol awards. Ten and twelve matches increase the prize. Winning tributes dissolve and new ones fall in, for up to twelve tumbles.</p></div>
      <div className="olympus-guide__mini-grid" aria-label="Eight matching emeralds anywhere on the board">{Array.from({length: 30}, (_, index) => <img key={index}
        className={index % 4 === 0 ? 'is-winning' : ''} src={art(index % 4 === 0 ? '3' : ['2','5','6'][index % 3])} alt="" />)}</div></section>
    <section className="olympus-guide__gate"><div><span className="olympus-guide__chapter">II · THE SUMMONING</span><h3>Two roads to the Council.</h3>
      <p>Four or more eagle scatters open {rules.initialSpins} free spins. Every paid spin also earns one spark: collect {rules.chargeTarget} to earn the Council without needing a scatter trigger.</p>
      <p>The scatter bonus locks your triggering wager. The spark bonus locks the average wager paid to fill that meter. Saved sparks and their funding survive other bonuses.</p></div>
      <div className="olympus-guide__gates" aria-hidden="true">{[0,1,2,3].map(value => <img key={value} src={art('FREE')} alt="" />)}<strong>{rules.initialSpins} FREE SPINS</strong></div></section>
    <section className="olympus-guide__council"><span className="olympus-guide__chapter">III · YOUR ALLEGIANCE</span><h3>Three gods. Three powers.</h3>
      <p>Choose once before the first Council spin. Your patron acts on spin 1, then every {rules.powerInterval} spins after that, including retriggers.</p>
      <div>{olympusPatrons(state).map(patron => <figure key={patron.id} className={`olympus-patron--${patron.id}`}><img src={OLYMPUS_PATRON_ART[patron.id]} alt="" />
        <figcaption><h4>{patron.name}</h4><p>{patron.description}</p></figcaption></figure>)}</div>
      <p>Wilds help one symbol group reach eight matches. A wild is paid once per tumble and never replaces a Gate or multiplier coin.</p></section>
    <section className="olympus-guide__multiplier"><div><span className="olympus-guide__chapter">IV · DIVINE ASCENT</span><h3>Let the power grow.</h3>
      <p>On a winning spin, 2×, 3×, 5× and 10× coins add together and multiply its tumble prize, up to 25× in the base game. In the Council, the multiplier starts at 1×, grows by each winning spin’s coins and stays for subsequent spins, up to {rules.multiplierCap}×.</p>
      <p>Three or more eagle scatters award five extra free spins, up to {rules.maximumSpins} Council spins in total. Clearing all 30 cells in one tumble awards an additional 10× wager prize.</p></div>
      <div className="olympus-guide__equation" aria-label="Two plus three adds five to your bonus multiplier"><span>2×</span><b>+</b><span>3×</span><b>→</b><strong>+5×</strong></div></section>
    <section className="olympus-guide__promise"><img src={art('ACE')} alt="" /><div><span className="olympus-guide__chapter">V · THE DIVINE PROMISE</span>
      <h3>The Council honours its debt.</h3><p>Your entire Council pays at least {rules.promiseMultiplier}× its locked wager. If its spin prizes finish below that amount, the last spin pays the difference. This guarantee applies to the whole bonus, not each spin.</p></div></section>
    <p className="olympus-guide__footnote">Existing saved classic Trials retain their original five-reel rules and funded wagers. Finish them before paid play. Spin / stop reveals an already settled result sooner. Sound and reduced-motion settings affect presentation only.</p>
  </article>
}
