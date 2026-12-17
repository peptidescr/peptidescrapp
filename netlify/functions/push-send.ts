import webpush from 'web-push'
import { sendDueReminders } from '../lib/pushHandlers.ts'
import { blobPromotionStore, blobQueueStore, blobScheduleStore, blobSubscriberStore } from '../lib/blobStore.ts'
import { toCatalogueBrand } from '../lib/catalogue.ts'
import { PROMO_PUSH_OPTIONS, sendPromotions } from '../lib/promotions.ts'

/**
 * Runs every minute (Netlify scheduled function) and pushes every reminder
 * that has come due, then the next batch of any promotion being sent
 * (netlify/lib/promotions.ts). Needs VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY and
 * VAPID_SUBJECT (a mailto: or https: contact) in the site's environment.
 */
export default async (): Promise<Response> => {
  const { VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY, VAPID_SUBJECT } = process.env
  if (!VAPID_PUBLIC_KEY || !VAPID_PRIVATE_KEY || !VAPID_SUBJECT) {
    console.error('push-send: VAPID_PUBLIC_KEY / VAPID_PRIVATE_KEY / VAPID_SUBJECT are not set')
    return new Response('not configured', { status: 500 })
  }
  webpush.setVapidDetails(VAPID_SUBJECT, VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY)

  const result = await sendDueReminders(blobScheduleStore(), async (subscription, payload) => {
    await webpush.sendNotification(subscription, payload, { TTL: 60 * 60, urgency: 'high' })
  })
  if (result.sent || result.failed || result.devicesRemoved) console.log('push-send', JSON.stringify(result))

  // Reminders first: they're time-sensitive. Promotions start sending from the promotions page; this finishes any
  // the page left part-way (closed before the end). Only the published deploy runs this schedule.
  const promos = await sendPromotions({
    brand: toCatalogueBrand(process.env.VITE_BRAND),
    promotions: blobPromotionStore(),
    queues: blobQueueStore(),
    subscribers: blobSubscriberStore(),
    schedules: blobScheduleStore(),
    send: async (subscription, payload) => {
      await webpush.sendNotification(subscription, payload, PROMO_PUSH_OPTIONS)
    },
  })
  if (promos.sent || promos.failed || promos.removed) console.log('push-send promotions', JSON.stringify(promos))
  return Response.json({ ...result, promotions: promos })
}

export const config = { schedule: '* * * * *' }
