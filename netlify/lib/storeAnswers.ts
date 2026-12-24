/** Reading the stores' answers, and the caller's origin: shared by the order, payment-link and promotions functions. */
import { isRecord } from '../../src/lib/untrusted.ts'
import type { RewardsApplied } from './checkout.ts'

/** A reward's id, as the stores write them. */
export const REWARD_ID = /^[a-z0-9_-]{1,40}$/

/** A sensible amount of money or points; undefined for anything else. */
export function money(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0 && value <= 100_000_000 ? value : undefined
}

/** PCR's answers may come bare or as `{ data: {...} }`. */
export function payload(body: unknown): Record<string, unknown> {
  if (!isRecord(body)) return {}
  return isRecord(body.data) ? body.data : body
}

/** Whether a request comes from this site's own pages. */
export function sameOrigin(req: Request): boolean {
  const origin = req.headers.get('origin')
  if (!origin) return false
  try {
    return origin === new URL(req.url).origin
  } catch {
    return false
  }
}

/**
 * UPD's `order.rewards` breakdown, by the names in its developer's sample (20 November 2026): `tierDiscount`,
 * `freeDeliveryBy` ("tier", "points" or null), `rewards` (ids), `rewardPoints`, `points`, `pointsValue`,
 * `creditUsd`. Null for a guest. Undefined when nothing was applied.
 */
export function readRewardsApplied(value: unknown): RewardsApplied | undefined {
  if (!isRecord(value)) return undefined
  const applied: RewardsApplied = {}
  const points = money(value.points)
  if (points) applied.pointsUsed = Math.round(points)
  const pointsValue = money(value.pointsValue)
  if (pointsValue) applied.pointsValueUsd = pointsValue
  const credit = money(value.creditUsd)
  if (credit) applied.creditUsd = credit
  const tier = money(value.tierDiscount)
  if (tier) applied.tierDiscountUsd = tier
  if (Array.isArray(value.rewards)) {
    const ids = value.rewards.filter((id): id is string => typeof id === 'string' && REWARD_ID.test(id))
    if (ids.length > 0) applied.rewards = ids.slice(0, 10)
  }
  const rewardPoints = money(value.rewardPoints)
  if (rewardPoints) applied.rewardPoints = Math.round(rewardPoints)
  if (value.freeDeliveryBy === 'tier' || value.freeDeliveryBy === 'points') applied.freeDeliveryBy = value.freeDeliveryBy
  return Object.keys(applied).length > 0 ? applied : undefined
}
