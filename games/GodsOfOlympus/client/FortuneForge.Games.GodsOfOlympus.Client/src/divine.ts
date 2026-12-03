import { record, natural, positive } from '@fortuneforge/slot-client-core/contracts/presentationValidation'

export type OlympusGod = 'zeus' | 'poseidon' | 'hades'
export type OlympusCouncilRules = { chargeTarget: number; initialSpins: number; maximumSpins: number; multiplierCap: number; promiseMultiplier: number; powerInterval: number }
export function isCouncilRules(value: unknown): value is OlympusCouncilRules {
  return record(value) && ['chargeTarget', 'initialSpins', 'maximumSpins', 'multiplierCap', 'promiseMultiplier', 'powerInterval']
    .every(key => positive(value[key]) && Number(value[key]) <= 10000) && Number(value.initialSpins) <= Number(value.maximumSpins)
}
export type OlympusDivineState = {
  charge: number; fundedWagerPoints: number; remaining: number; wagerPoints: number
  god: OlympusGod | null; multiplier: number; played: number; awardedPoints: number
  mathVersion?: 'olympus-divine-v6' | 'olympus-divine-v7' | null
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
    (value.mathVersion == null || value.mathVersion === 'olympus-divine-v6' || value.mathVersion === 'olympus-divine-v7') &&
    (value.fundingRemainderPoints == null || natural(value.fundingRemainderPoints) &&
      value.fundingRemainderPoints < (rules?.chargeTarget ?? 10000) &&
      (value.fundingRemainderPoints === 0 || value.mathVersion === 'olympus-divine-v7'))
}
export const OLYMPUS_PATRONS = [
  { id: 'zeus', name: 'Zeus', title: 'Lord of the Storm', symbol: 'POWER', description: 'Lightning transforms chalices and emeralds into premium tributes or wilds.' },
  { id: 'poseidon', name: 'Poseidon', title: 'Master of the Tides', symbol: 'SEAL_ROWS', description: 'A rising tide places two wilds on the board.' },
  { id: 'hades', name: 'Hades', title: 'Keeper of the Underworld', symbol: 'PAW', description: 'Six tributes become the most common symbol on the board.' },
] as const
