import { OLYMPUS_PATRONS, type OlympusGod } from './divine'
import zeusCard from './assets/art/patrons/zeus-selection-v5.png'
import poseidonCard from './assets/art/patrons/poseidon-selection-v1.png'
import hadesCard from './assets/art/patrons/hades-selection-v2.png'

const selectionArt: Record<OlympusGod, string> = { zeus: zeusCard, poseidon: poseidonCard, hades: hadesCard }

export function OlympusPatronCard({ patron, selected, disabled, onChoose }: {
  patron: typeof OLYMPUS_PATRONS[number]
  selected: boolean
  disabled: boolean
  onChoose: () => void
}) {
  return <button type="button"
    className={`olympus-patron olympus-patron--${patron.id} olympus-patron--illustrated`}
    aria-label={`Choose ${patron.name}`} aria-pressed={selected} disabled={disabled} onClick={onChoose}>
    <img className="olympus-patron__card-art" src={selectionArt[patron.id]} alt="" />
    <span className="olympus-patron__card-copy">
      <small>{patron.title}</small><strong>{patron.name}</strong><span>{patron.description}</span>
    </span>
  </button>
}
