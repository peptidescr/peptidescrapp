import { describe, expect, it } from 'vitest'
import type { FetchLike } from './catalogue.ts'
import { fetchPcrPayLink, handlePayLinkRequest, pickMessage } from './pcrPay.ts'

const TOKEN = 'aaa.bbb.ccc'
const PAY = 'https://catalog.peptidescostarica.net/api/orders/pay'

function pcr(reply: () => Response) {
  const calls: { url: string; body?: unknown; headers?: Record<string, string> }[] = []
  const fetchFn: FetchLike = async (url, init) => {
    calls.push({ url, body: init?.body ? JSON.parse(init.body) : undefined, headers: init?.headers })
    return reply()
  }
  return { fetchFn, calls }
}

const post = (body: unknown, headers: Record<string, string> = {}) =>
  new Request('https://staging--peptidescr.netlify.app/api/orders/pay', {
    method: 'POST',
    headers: { Origin: 'https://staging--peptidescr.netlify.app', 'Content-Type': 'application/json', Authorization: `Bearer ${TOKEN}`, ...headers },
    body: JSON.stringify(body),
  })

describe("PCR's fresh payment link", () => {
  it('asks PCR with the bearer token, the order number and the language, and passes the link on exactly', async () => {
    const link = 'https://catalog.peptidescostarica.net/pay-bank?lang=es#tok-123'
    const net = pcr(() => Response.json({ paymentUrl: link, expiresAt: '2026-12-09T15:00:00Z', paymentMethod: 'sinpe', status: 'pending' }))
    expect(await fetchPcrPayLink(net.fetchFn, TOKEN, 'APP-ABC123', 'es')).toEqual({ ok: true, paymentUrl: link, expiresAt: '2026-12-09T15:00:00Z' })
    expect(net.calls[0]).toMatchObject({ url: PAY, body: { orderNumber: 'APP-ABC123', lang: 'es' }, headers: { Authorization: `Bearer ${TOKEN}` } })
  })

  it("passes on PCR's code and its message in the customer's language", async () => {
    const net = pcr(() => Response.json({ errorCode: 'payment_in_progress', message: { es: 'Revisá en unos minutos.', en: 'Check again in a few minutes.' } }, { status: 409 }))
    expect(await fetchPcrPayLink(net.fetchFn, TOKEN, 'APP-ABC123', 'en')).toEqual({ ok: false, error: 'refused', code: 'payment_in_progress', message: 'Check again in a few minutes.' })
    const signedOut = pcr(() => Response.json({ errorCode: 'sign_in_required' }, { status: 401 }))
    expect(await fetchPcrPayLink(signedOut.fetchFn, TOKEN, 'APP-ABC123', 'es')).toEqual({ ok: false, error: 'unauthorized' })
    const down = pcr(() => new Response('oops', { status: 500 }))
    expect(await fetchPcrPayLink(down.fetchFn, TOKEN, 'APP-ABC123', 'es')).toEqual({ ok: false, error: 'failed' })
  })

  it('reads the message in whichever layout PCR uses', () => {
    expect(pickMessage({ message_es: 'Hola', message_en: 'Hi' }, 'es')).toBe('Hola')
    expect(pickMessage({ data: { messageEs: 'Hola', messageEn: 'Hi' } }, 'en')).toBe('Hi')
    expect(pickMessage({ message: 'Only one' }, 'en')).toBe('Only one')
    expect(pickMessage({ message: { es: 'Solo español' } }, 'en')).toBe('Solo español')
    expect(pickMessage({}, 'es')).toBeUndefined()
  })

  it('reads the message from `error` as the doc gives it, never a bare code', () => {
    expect(pickMessage({ error: 'Se está procesando un cobro con tarjeta. Revisá en unos minutos.', errorCode: 'payment_in_progress' }, 'es')).toBe(
      'Se está procesando un cobro con tarjeta. Revisá en unos minutos.',
    )
    expect(pickMessage({ error: { es: 'Pedido vencido.', en: 'Order expired.' }, errorCode: 'order_expired' }, 'en')).toBe('Order expired.')
    expect(pickMessage({ error: 'already_paid' }, 'es')).toBeUndefined()
  })

  it('takes requests only from this site, signed in, for PCR, with an order number', async () => {
    const ok = () => Response.json({ paymentUrl: 'https://catalog.peptidescostarica.net/pay-card?order=APP-1&token=t' })
    expect((await handlePayLinkRequest(post({ orderNumber: 'APP-ABC123', lang: 'en' }), 'pcr', pcr(ok).fetchFn)).status).toBe(200)
    expect((await handlePayLinkRequest(post({ orderNumber: 'APP-ABC123' }, { Origin: 'https://evil.example' }), 'pcr', pcr(ok).fetchFn)).status).toBe(403)
    expect((await handlePayLinkRequest(post({ orderNumber: 'APP-ABC123' }, { Authorization: '' }), 'pcr', pcr(ok).fetchFn)).status).toBe(401)
    expect((await handlePayLinkRequest(post({ orderNumber: 'bad number!' }), 'pcr', pcr(ok).fetchFn)).status).toBe(400)
    expect((await handlePayLinkRequest(post({ orderNumber: 'APP-ABC123' }), 'upd', pcr(ok).fetchFn)).status).toBe(404)
  })
})
