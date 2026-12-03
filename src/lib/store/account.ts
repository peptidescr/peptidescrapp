/**
 * The customer's store account as the Home, Rewards, Refer and checkout
 * screens show it (Part B). The store keeps the real balances and every rule;
 * the app only displays them and sends what the customer chooses to spend with
 * an order.
 *
 * It comes from the customer's own store account (src/lib/store/session.ts):
 * the store's GET /api/customer/rewards, read through our /api/rewards
 * (src/lib/store/storeRewards.ts), with the rules the store sent. Testing uses a
 * test customer on the store's own accounts; the app has no test account of its
 * own any more (removed 27 November 2026).
 *
 * Money is in dollars (both stores charge in USD).
 */
import type { FixedReward, StoreRules, Tier } from './rules'
import { useStoreRewards } from './storeRewards'

export interface ReferralActivity {
  /** The friend's name or initials, as the store gives it. */
  name: string
  /** ISO date. */
  at: string
  /** Earned once the friend's first order is paid and delivered. */
  status: 'earned' | 'pending'
  amountUsd?: number
}

export interface TierStatus {
  current: Tier
  /** How it was reached: 'spend' or 'referrals' (the store's word, kept as sent). */
  earnedBy?: string
  /** ISO date it lasts until, when it runs out (a referral Lab). */
  until?: string
  /** Spend over the last 12 months, in dollars. */
  spend12moUsd?: number
  /** Referrals completed over the last 12 months (the store's `referrals12Months`). */
  referrals12mo?: number
  /** The next tier and what's left to reach it; absent at the top. */
  next?: { tier: Tier; spendToGoUsd?: number; referralsToGo?: number }
}

/** One change to the balance (the store sends the last 50). */
export interface HistoryEntry {
  /** ISO date. */
  at: string
  /** Why, as the store's code: order_earned, order_reversed, referral, referral_bonus, redeemed, redeem_returned, adjustment. */
  reason?: string
  /** The store's note, in its words, e.g. "Referral D.R. (USP-…)". */
  note?: string
  /** Points added (positive) or spent (negative). */
  points?: number
  /** Credit added or spent, in dollars. */
  creditUsd?: number
}

export interface StoreAccount {
  /** False when the store has rewards switched off: the app hides earning and spending. */
  enabled: boolean
  /** What Home greets them by. */
  displayName?: string
  points: number
  /** What the points are worth, in dollars (the store's figure). */
  pointsValueUsd: number
  /** Store credit ready to use, in dollars. */
  creditUsd: number
  tier: TierStatus
  referral: {
    code?: string
    /** The full share link. */
    link?: string
    /** Friends whose first order has been paid and delivered. */
    completed: number
    activity: ReferralActivity[]
  }
  rewards: FixedReward[]
  rules: StoreRules
  history: HistoryEntry[]
}

/** The signed-in customer's account, once read from the store; null when signed out or not read yet. */
export function useStoreAccount(): StoreAccount | null {
  return useStoreRewards().account
}
