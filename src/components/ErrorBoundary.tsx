import { Component, type ReactNode } from 'react'
import i18n from '../i18n'
import { Button } from './ui/button'

/**
 * What shows if drawing a screen fails, instead of an empty page. What the customer saved is in the phone's database,
 * which this never touches; reloading starts the app again from it.
 */
export class ErrorBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  override state = { failed: false }

  static getDerivedStateFromError() {
    return { failed: true }
  }

  override render() {
    if (!this.state.failed) return this.props.children
    return (
      <main role="alert" className="flex min-h-dvh flex-col items-center justify-center gap-4 bg-background px-6 text-center">
        <h1 className="max-w-sm font-display text-xl font-bold leading-snug text-foreground">{i18n.t('crash.title')}</h1>
        <p className="max-w-sm text-sm text-muted-foreground">{i18n.t('crash.body')}</p>
        <Button onClick={() => window.location.reload()}>{i18n.t('crash.reload')}</Button>
      </main>
    )
  }
}
