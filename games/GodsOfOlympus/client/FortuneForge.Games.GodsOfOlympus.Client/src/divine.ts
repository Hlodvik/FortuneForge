import { record, natural, positive } from '@fortuneforge/slot-client-core/contracts/presentationValidation'

export type OlympusGod = 'zeus' | 'poseidon' | 'hades'
export const OLYMPUS_PATRON_MATH_VERSION = 'olympus-divine-v8'
export type OlympusCouncilRules = { chargeTarget: number; initialSpins: number; maximumSpins: number; multiplierCap: number; promiseMultiplier: number; powerInterval: number }
export function isCouncilRules(value: unknown): value is OlympusCouncilRules {
  return record(value) && ['chargeTarget', 'initialSpins', 'maximumSpins', 'multiplierCap', 'promiseMultiplier', 'powerInterval']
    .every(key => positive(value[key]) && Number(value[key]) <= 10000) && Number(value.initialSpins) <= Number(value.maximumSpins)
}
export type OlympusDivineState = {
  charge: number; fundedWagerPoints: number; remaining: number; wagerPoints: number
  god: OlympusGod | null; multiplier: number; played: number; awardedPoints: number
  mathVersion?: 'olympus-divine-v6' | 'olympus-divine-v7' | typeof OLYMPUS_PATRON_MATH_VERSION | null
  fundingRemainderPoints?: number
}
export const isOlympusGod = (value: unknown): value is OlympusGod => value === 'zeus' || value === 'poseidon' || value === 'hades'
export function isDivineState(value: unknown, rules?: OlympusCouncilRules): value is OlympusDivineState {
  return record(value) && natural(value.charge) && (rules == null || value.charge < rules.chargeTarget) && natural(value.fundedWagerPoints) &&
    value.fundedWagerPoints >= value.charge * 2 && value.fundedWagerPoints <= value.charge * 2000 &&
    natural(value.remaining) && natural(value.wagerPoints) &&
    (value.remaining > 0 ? value.wagerPoints >= 2 : value.wagerPoints === 0) &&
    (value.god === null || isOlympusGod(value.god)) && positive(value.multiplier) &&
    natural(value.played) && (rules == null || value.played + value.remaining <= rules.maximumSpins && value.multiplier <= rules.multiplierCap) && natural(value.awardedPoints) &&
    (value.played === 0 || value.god !== null) &&
    (value.mathVersion == null || value.mathVersion === 'olympus-divine-v6' || value.mathVersion === 'olympus-divine-v7' || value.mathVersion === OLYMPUS_PATRON_MATH_VERSION) &&
    (value.fundingRemainderPoints == null || natural(value.fundingRemainderPoints) &&
      value.fundingRemainderPoints < (rules?.chargeTarget ?? 10000) &&
      (value.fundingRemainderPoints === 0 || value.mathVersion === 'olympus-divine-v7' || value.mathVersion === OLYMPUS_PATRON_MATH_VERSION))
}
export const OLYMPUS_PATRONS = [
  { id: 'zeus', name: 'Zeus', title: 'Lord of Olympus', symbol: 'POWER', description: 'Zeus turns gold hoards and emeralds into high-paying symbols.' },
  { id: 'poseidon', name: 'Poseidon', title: 'Lord of the Sea', symbol: 'SEAL_ROWS', description: 'Poseidon sends a wave of wilds across the board. Wilds fill in missing matches.' },
  { id: 'hades', name: 'Hades', title: 'Lord of the Underworld', symbol: 'PAW', description: 'Hades spreads the most common symbol across the board and makes it pay more.' },
] as const

export type OlympusPatron = Omit<typeof OLYMPUS_PATRONS[number], 'description'> & { description: string }
const legacyDescriptions: Record<OlympusGod, string> = {
  zeus: 'Zeus turns gold hoards and emeralds into high-paying symbols or wilds.',
  poseidon: 'Poseidon places two wilds across the board. Wilds fill in missing matches.',
  hades: 'Hades spreads the most common symbol across the board.',
}
export function olympusPatrons(state?: OlympusDivineState): readonly OlympusPatron[] {
  const legacy = state && (state.remaining > 0 || state.charge > 0) && state.mathVersion !== OLYMPUS_PATRON_MATH_VERSION
  return legacy ? OLYMPUS_PATRONS.map(patron => ({ ...patron, description: legacyDescriptions[patron.id] })) : OLYMPUS_PATRONS
}
