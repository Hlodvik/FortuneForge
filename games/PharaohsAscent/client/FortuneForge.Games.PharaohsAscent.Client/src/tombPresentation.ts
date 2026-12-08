import type { TombFunding } from './tomb'

const percentage = new Intl.NumberFormat('en-ZA', { style: 'percent', maximumFractionDigits: 2 })

export function describeTombCharge(funding: TombFunding | null | undefined, reelPointValueInCents: number) {
  if (!funding?.chargePerPaidSpin || !funding.scarabBonusCharge || !funding.rewardPointValueInCents || !funding.minimumScarabs) return null

  const stakeShare = percentage.format(funding.rewardPointValueInCents / reelPointValueInCents)
  return {
    chargeRule: `+${funding.chargePerPaidSpin} charge per paid spin. +${funding.scarabBonusCharge} more for ${funding.minimumScarabs}+ red scarabs anywhere.`,
    stakeRule: `The expedition stake is ${stakeShare} of the average paid bet that filled the meter, rounded down to whole reel points before conversion.`,
  }
}
