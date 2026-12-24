import { lazy, useState, type ComponentType } from 'react'
import { reloadOnce } from './reloadOnce'

/**
 * A screen whose code loads the first time it's shown, or earlier through `preload` (App does that once the phone is
 * idle). Once loaded it renders straight away: React's own `lazy` alone would still show the fallback for a moment.
 */
export function lazyScreen<P extends object>(load: () => Promise<ComponentType<P>>) {
  let loaded: ComponentType<P> | undefined
  const fetchScreen = async () => (loaded ??= await load())

  const Lazy = lazy(async () => {
    try {
      return { default: await fetchScreen() }
    } catch (error) {
      // A file from before an update: wait for the reload rather than show an error on the way out.
      if (reloadOnce()) return new Promise<never>(() => {})
      throw error
    }
  }) as unknown as ComponentType<P>

  /** Chosen once per showing, so a screen on display is never swapped (and its state lost) when loading finishes. */
  function Screen(props: P) {
    const [Shown] = useState(() => loaded ?? Lazy)
    return <Shown {...props} />
  }

  /** Fetches the code early. A failure here is silent: the screen tries again when it's opened. */
  const preload = () => fetchScreen().then(
    () => undefined,
    () => undefined,
  )
  return Object.assign(Screen, { preload })
}
