// Pulled into the generated service worker via workbox.importScripts (see vite.config.ts).
// Plain JS on purpose: it runs outside the app bundle, so it can't import app code.

// --- Tapping a reminder ----------------------------------------------------
// Focuses the already-open app window, or opens the app if it's closed, and says
// where to go: a dose reminder to Track > Today, a vial reminder to Home (see
// src/lib/deepLinks.ts, which maps these names to pages). A window that is
// already open is told by message; a closed app is opened with ?open=<target>.
// Notifications from before this carried no target and open the app where it was.
// A promotion that links to the store's website carries `url` instead, opened as is.
self.addEventListener('notificationclick', (event) => {
  event.notification.close()
  const data = event.notification.data || {}
  if (data.url) {
    event.waitUntil(self.clients.openWindow(data.url))
    return
  }
  const target = data.open || ''
  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((windows) => {
      for (const client of windows) {
        if ('focus' in client) {
          if (target) client.postMessage({ type: 'open', target })
          return client.focus()
        }
      }
      return self.clients.openWindow(target ? '/?open=' + encodeURIComponent(target) : '/')
    }),
  )
})

// --- Closed-app reminders (Web Push) ---------------------------------------
// The push server only ever sends `{ tag }` (src/lib/pushSchedule.ts), one of:
//   "<protocolId>|<ISO time>"                         — a dose reminder
//   "vial|<vialId>|<discard|expiry>|<yyyy-MM-dd>"     — a vial date reminder
// Everything visible — names, the dose, dates, the language — is looked up
// here from the phone's own IndexedDB, so none of it ever has to leave the device.

const TEXT = {
  en: {
    body: (dose, time) => 'Time for your ' + dose + ' dose (' + time + ').',
    generic: 'Time for your dose.',
    vialDiscard: (date) => 'Vial discard-by date: ' + date + '.',
    vialExpiry: (date) => 'Vial expiry on the label: ' + date + '.',
    vialGeneric: 'A vial needs your attention.',
  },
  'es-CR': {
    body: (dose, time) => 'Es hora de tu dosis de ' + dose + ' (' + time + ').',
    generic: 'Es hora de tu dosis.',
    vialDiscard: (date) => 'Fecha de descarte del vial: ' + date + '.',
    vialExpiry: (date) => 'Vencimiento del vial según la etiqueta: ' + date + '.',
    vialGeneric: 'Un vial necesita tu atención.',
  },
}

function openDatabase() {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open('peptidescr')
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error)
  })
}

function readRecord(db, store, key) {
  return new Promise((resolve) => {
    try {
      const request = db.transaction(store).objectStore(store).get(key)
      request.onsuccess = () => resolve(request.result)
      request.onerror = () => resolve(undefined)
    } catch (err) {
      resolve(undefined)
    }
  })
}

// 12-hour clock with AM/PM, matching formatClock in src/lib/dates.ts.
function formatTime(iso) {
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return ''
  const hours = date.getHours()
  return (hours % 12 === 0 ? 12 : hours % 12) + ':' + String(date.getMinutes()).padStart(2, '0') + ' ' + (hours < 12 ? 'AM' : 'PM')
}

// The dose in force on the day of `iso`: a plain-JS copy of doseOn in
// src/lib/titration.ts (titration.test.ts checks the two agree). A titrated
// protocol steps through its doses by calendar weeks from its start date.
function doseOnDay(protocol, iso) {
  const steps = protocol.titration && protocol.titration.steps
  const at = new Date(iso)
  if (!Array.isArray(steps) || steps.length < 2 || Number.isNaN(at.getTime())) return protocol.doseAmount
  const start = String(protocol.startDate).split('-').map(Number)
  const startDay = new Date(start[0], start[1] - 1, start[2])
  const day = new Date(at.getFullYear(), at.getMonth(), at.getDate())
  // Rounded: a day across a daylight-saving change is 23 or 25 hours long.
  const offset = Math.round((day.getTime() - startDay.getTime()) / 86400000)
  let stepEnd = 0
  for (let i = 0; i < steps.length - 1; i++) {
    stepEnd += steps[i].weeks * 7
    if (offset < stepEnd) return steps[i].doseAmount
  }
  return steps[steps.length - 1].doseAmount
}

// dd/MM/yyyy, matching formatDate in src/lib/dates.ts.
function formatDay(isoDay) {
  const parts = String(isoDay || '').split('-')
  return parts.length === 3 ? parts[2] + '/' + parts[1] + '/' + parts[0] : ''
}

// The vial's *current* dates are read, not the ones it had when the push was
// scheduled, so an edit made since then still shows correctly.
async function buildVialReminder(vialId, kind) {
  let vial
  let protocol
  let compound
  let locale = 'es-CR'
  try {
    const db = await openDatabase()
    const settings = await readRecord(db, 'settings', 1)
    if (settings && settings.locale) locale = settings.locale
    if (vialId) vial = await readRecord(db, 'vials', vialId)
    if (vial && vial.protocolId) protocol = await readRecord(db, 'protocols', vial.protocolId)
    if (vial) compound = await readRecord(db, 'compounds', vial.compoundId)
    db.close()
  } catch (err) {
    // Fall through to the generic text below.
  }

  const text = TEXT[locale] || TEXT['es-CR']
  const title = (protocol && protocol.name) || (compound && compound.name) || 'peptidescr'
  const date = vial && (kind === 'expiry' ? vial.expiresOn : vial.discardOn)
  if (!vial || vial.status !== 'active' || !date) return { title, body: text.vialGeneric }
  return { title, body: kind === 'expiry' ? text.vialExpiry(formatDay(date)) : text.vialDiscard(formatDay(date)) }
}

async function buildReminder(tag) {
  const parts = tag.split('|')
  if (parts[0] === 'vial') return buildVialReminder(parts[1], parts[2])
  const [protocolId, iso] = parts
  let protocol
  let compound
  let locale = 'es-CR'
  try {
    const db = await openDatabase()
    const settings = await readRecord(db, 'settings', 1)
    if (settings && settings.locale) locale = settings.locale
    if (protocolId) protocol = await readRecord(db, 'protocols', protocolId)
    if (protocol) compound = await readRecord(db, 'compounds', protocol.compoundId)
    db.close()
  } catch (err) {
    // Fall through to the generic text below.
  }

  const text = TEXT[locale] || TEXT['es-CR']
  if (!protocol) return { title: 'peptidescr', body: text.generic }
  return {
    title: protocol.name || (compound && compound.name) || 'peptidescr',
    body: text.body(doseOnDay(protocol, iso) + ' ' + protocol.doseUnit, formatTime(iso)),
  }
}

// --- Promotions (Web Push) -------------------------------------------------
// Written by the marketing lead (netlify/lib/promotions.ts), so the push carries
// its own text: `{ type: "promo", id, title, body, url? }`. `url` is a path in
// this app ("/?open=shop", opened through the same ?open= targets as reminders)
// or a page on the store's website.
function showPromotion(promo) {
  const data = {}
  const url = typeof promo.url === 'string' ? promo.url : ''
  if (url.charAt(0) === '/' && url.charAt(1) !== '/') {
    try {
      data.open = new URL(url, self.location.origin).searchParams.get('open') || ''
    } catch (err) {
      // Opens the app where it was.
    }
  } else if (url.indexOf('https://') === 0) {
    data.url = url
  }
  return self.registration.showNotification(String(promo.title || ''), {
    body: String(promo.body || ''),
    tag: 'promo-' + String(promo.id || ''),
    icon: '/brand/icon-192.png',
    badge: '/brand/icon-192.png',
    data,
  })
}

self.addEventListener('push', (event) => {
  event.waitUntil(
    (async () => {
      let tag = ''
      try {
        const payload = (event.data && event.data.json()) || {}
        if (payload.type === 'promo' && payload.title) return showPromotion(payload)
        tag = payload.tag || ''
      } catch (err) {
        // Malformed payload: still show *something* — a push must always
        // produce a visible notification, or the browser revokes the subscription.
      }
      const { title, body } = await buildReminder(tag)
      await self.registration.showNotification(title, {
        body,
        tag: tag || 'peptidescr-dose',
        icon: '/brand/icon-192.png',
        badge: '/brand/icon-192.png',
        // Where a tap goes (see the notificationclick handler above).
        data: { open: tag.split('|')[0] === 'vial' ? 'home' : 'today' },
      })
    })(),
  )
})
