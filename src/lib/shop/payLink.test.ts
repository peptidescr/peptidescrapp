import { describe, expect, it } from 'vitest'
import { readPayLinkReply } from './payLink'

describe('readPayLinkReply', () => {
  it('reads a fresh link, a refusal with its message, a lost sign-in and anything else as failed', () => {
    expect(readPayLinkReply({ ok: true, paymentUrl: 'https://catalog.peptidescostarica.net/pay-bank#t' })).toEqual({
      status: 'ready',
      paymentUrl: 'https://catalog.peptidescostarica.net/pay-bank#t',
    })
    expect(readPayLinkReply({ ok: true, paymentUrl: 'javascript:alert(1)' })).toEqual({ status: 'failed' })
    expect(readPayLinkReply({ ok: false, error: 'refused', code: 'already_paid', message: 'Ya está pago.' })).toEqual({
      status: 'refused',
      code: 'already_paid',
      message: 'Ya está pago.',
    })
    expect(readPayLinkReply({ ok: false, error: 'unauthorized' })).toEqual({ status: 'signedOut' })
    expect(readPayLinkReply(null)).toEqual({ status: 'failed' })
  })
})
