/**
 * A new version replaces the old one's files at once, so an app left open can ask for a file that's gone. Reloading
 * brings the new version. Once a minute at most: if the reload didn't help (no connection, say), the crash screen
 * shows instead of the page reloading for ever.
 */
const KEY = 'reloadedForMissingFile'
const WAIT_MS = 60_000

/** Reloads the page and says so, unless it just did, or can't remember whether it did. */
export function reloadOnce(
  storage: Pick<Storage, 'getItem' | 'setItem'> = sessionStorage,
  reload: () => void = () => window.location.reload(),
  now: number = Date.now(),
): boolean {
  try {
    if (now - Number(storage.getItem(KEY) ?? 0) < WAIT_MS) return false
    storage.setItem(KEY, String(now))
  } catch {
    return false
  }
  reload()
  return true
}
