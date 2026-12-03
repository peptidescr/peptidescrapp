/**
 * A fresh payment link for an unpaid Peptides CR order, asked of /api/orders/pay (netlify/lib/pcrPay.ts) each time
 * the order is opened: PCR's links run out (card 30 minutes, SINPE or bank 7 days) and its developer asked that they
 * aren't kept. PCR's refusals come with its own message for the customer, shown as it is.
 */
import { useCallback, useEffect, useState } from 'react'
import { storeAccessToken } from '../store/session'

export type PayLinkState =
  | { status: 'loading' }
  | { status: 'ready'; paymentUrl: string }
  /** PCR said the order can't be paid now: `code` (already_paid, payment_in_progress…) and its message, if any. */
  | { status: 'refused'; code?: string; message?: string }
  /** Signed out, or the sign-in expired. */
  | { status: 'signedOut' }
  /** No answer (offline, PCR down): worth another try. */
  | { status: 'failed' }

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

/** Reads /api/orders/pay's answer (PayLinkReply). */
export function readPayLinkReply(body: unknown): PayLinkState {
  if (!isRecord(body)) return { status: 'failed' }
  if (body.ok === true && typeof body.paymentUrl === 'string') {
    try {
      if (new URL(body.paymentUrl).protocol === 'https:') return { status: 'ready', paymentUrl: body.paymentUrl }
    } catch {
      // Not a link: failed, below.
    }
    return { status: 'failed' }
  }
  if (body.error === 'unauthorized') return { status: 'signedOut' }
  if (body.error === 'refused') {
    return {
      status: 'refused',
      ...(typeof body.code === 'string' ? { code: body.code } : {}),
      ...(typeof body.message === 'string' ? { message: body.message } : {}),
    }
  }
  return { status: 'failed' }
}

export async function fetchPayLink(orderNumber: string, lang: 'es' | 'en', fetchFn: typeof fetch = fetch): Promise<PayLinkState> {
  const token = await storeAccessToken()
  if (!token) return { status: 'signedOut' }
  try {
    const response = await fetchFn('/api/orders/pay', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify({ orderNumber, lang }),
    })
    return readPayLinkReply(await response.json().catch(() => null))
  } catch {
    return { status: 'failed' }
  }
}

/**
 * The fresh link for `orderNumber`, asked when it's given (null: nothing asked, e.g. not a PCR order or nothing to
 * pay). `retry` asks again.
 */
export function usePayLink(orderNumber: string | null, lang: 'es' | 'en'): { state: PayLinkState | null; retry: () => void } {
  const [answer, setAnswer] = useState<{ key: string; state: PayLinkState } | null>(null)
  const [attempt, setAttempt] = useState(0)
  const key = orderNumber ? `${orderNumber}:${lang}:${attempt}` : null
  useEffect(() => {
    if (!orderNumber || !key) return
    let stopped = false
    void fetchPayLink(orderNumber, lang).then((state) => {
      if (!stopped) setAnswer({ key, state })
    })
    return () => {
      stopped = true
    }
  }, [orderNumber, lang, key])
  const retry = useCallback(() => setAttempt((n) => n + 1), [])
  if (!key) return { state: null, retry }
  return { state: answer?.key === key ? answer.state : { status: 'loading' }, retry }
}
