/**
 * Sample rules and a sample account, for tests only (never imported by the app). The numbers are the marketing
 * lead's proposal as the developer chose it on 18 November 2026 (1 point per $1, 100 points = $3, spent from 250;
 * Bench / Lab at $1,500 a year or 25 referrals / Institute at $5,000; the Referral Model's $20, +$25 at 5, +$75 at
 * 10; fixed rewards at placeholder prices). Real accounts always carry the store's own rules.
 */
import type { StoreAccount } from './account'
import type { FixedReward, StoreRules } from './rules'

export const TEST_RULES: StoreRules = {
  pointsPerDollar: 1,
  pointValueUsd: 0.03,
  minimumRedeem: 250,
  tiers: [
    { tier: 'bench', spendUsd: 0, discountPercent: 0, freeDelivery: false, pointsMultiplier: 1, earlyAccess: false },
    { tier: 'lab', spendUsd: 1500, referrals: 25, months: 12, discountPercent: 5, freeDelivery: true, pointsMultiplier: 1, earlyAccess: false },
    { tier: 'institute', spendUsd: 5000, discountPercent: 10, freeDelivery: true, pointsMultiplier: 1.5, earlyAccess: true },
  ],
  tierWindowMonths: 12,
  referral: {
    creditPerReferralUsd: 20,
    minimumFirstOrderUsd: 100,
    milestones: [
      { referrals: 5, bonusCreditUsd: 25 },
      { referrals: 10, bonusCreditUsd: 75 },
      { referrals: 25, tier: 'lab', months: 12 },
    ],
  },
}

export const TEST_FIXED_REWARDS: FixedReward[] = [
  { id: 'free_delivery', points: 300 },
  { id: 'reconstitution_solution', points: 400 },
]

/** A sample account: 900 points ($27), $60 credit, $900 spent this year (Bench, $600 short of Lab), three referrals. */
export const SAMPLE_ACCOUNT: StoreAccount = {
  enabled: true,
  displayName: 'Dr. Morgan',
  points: 900,
  pointsValueUsd: 27,
  creditUsd: 60,
  tier: { current: 'bench', earnedBy: 'spend', spend12moUsd: 900, next: { tier: 'lab', spendToGoUsd: 600, referralsToGo: 22 } },
  referral: {
    code: 'MORGAN20',
    link: 'https://app.example.com/?ref=MORGAN20',
    completed: 3,
    activity: [
      { name: 'Rivera Lab', at: '2026-10-09', status: 'earned', amountUsd: 20 },
      { name: 'J. Chen', at: '2026-09-27', status: 'earned', amountUsd: 20 },
      { name: 'Patel Lab', at: '2026-09-12', status: 'earned', amountUsd: 20 },
      { name: 'Okafor Lab', at: '2026-10-14', status: 'pending' },
    ],
  },
  rewards: TEST_FIXED_REWARDS,
  rules: TEST_RULES,
  history: [],
}
