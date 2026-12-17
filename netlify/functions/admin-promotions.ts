import webpush from 'web-push'
import { blobPromotionStore, blobQueueStore, blobScheduleStore, blobSubscriberStore } from '../lib/blobStore.ts'
import { toCatalogueBrand } from '../lib/catalogue.ts'
import { handleAdminRequest, PROMO_PUSH_OPTIONS } from '../lib/promotions.ts'

/**
 * The marketing lead's promotions page (/admin/promotions) talks to this: list, save, delete, test, send, and
 * continue a send. Needs PROMO_ADMIN_PASSWORD, plus the VAPID keys push-send uses.
 */
export default async (req: Request): Promise<Response> => {
  const { VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY, VAPID_SUBJECT, PROMO_ADMIN_PASSWORD } = process.env
  const pushReady = Boolean(VAPID_PUBLIC_KEY && VAPID_PRIVATE_KEY && VAPID_SUBJECT)
  if (pushReady) webpush.setVapidDetails(VAPID_SUBJECT!, VAPID_PUBLIC_KEY!, VAPID_PRIVATE_KEY!)
  return handleAdminRequest(req, {
    brand: toCatalogueBrand(process.env.VITE_BRAND),
    promotions: blobPromotionStore(),
    queues: blobQueueStore(),
    subscribers: blobSubscriberStore(),
    schedules: blobScheduleStore(),
    password: pushReady ? PROMO_ADMIN_PASSWORD : undefined,
    vapidPublicKey: VAPID_PUBLIC_KEY,
    // A test is looked at straight away: an hour is plenty.
    send: async (subscription, payload) => {
      await webpush.sendNotification(subscription, payload, { ...PROMO_PUSH_OPTIONS, TTL: 60 * 60 })
    },
    broadcast: async (subscription, payload) => {
      await webpush.sendNotification(subscription, payload, PROMO_PUSH_OPTIONS)
    },
  })
}

export const config = {
  path: '/api/admin/promotions',
  // One person at a desk; this also slows down password guessing.
  rateLimit: { windowLimit: 30, windowSize: 60, aggregateBy: ['ip', 'domain'] },
}
