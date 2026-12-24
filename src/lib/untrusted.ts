/**
 * Small checks for data from outside the app: a store's answer, a backup file, a saved row. Shared by the app and the
 * Netlify functions, so both sides judge the same value the same way.
 */

/** A plain object: not null, not an array. */
export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

/** An https link of a sensible length; undefined for anything else, whatever the sender put there. */
export function httpsUrl(value: unknown): string | undefined {
  if (typeof value !== 'string' || value.length > 500) return undefined
  try {
    return new URL(value).protocol === 'https:' ? value : undefined
  } catch {
    return undefined
  }
}

/** Control characters and angle brackets become spaces. */
export function withoutMarkup(text: string): string {
  // eslint-disable-next-line no-control-regex
  return text.replace(/[\u0000-\u001f\u007f<>]/g, ' ')
}
