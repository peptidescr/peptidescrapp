import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './i18n'
import './index.css'
import App from './App.tsx'
import { ErrorBoundary } from './components/ErrorBoundary'
import { startCustomCompoundSync } from './lib/customCompounds'
import { startStoreCompoundSync } from './lib/storeCatalogue'
import { captureReferral } from './lib/store/referral'
import { guardAgainstTranslators } from './lib/translationGuard'

// Before React touches the page: a browser translating it (Chrome's translator) must not be able to blank the app.
guardAgainstTranslators()
// A referral link (?ref=CODE) is kept for the customer's orders before anything reads the address.
captureReferral()
startCustomCompoundSync()
startStoreCompoundSync()

// App puts each page back where it was left (its scrollMemory); the browser's own attempt, on the phone's back button,
// undid that.
history.scrollRestoration = 'manual'

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <ErrorBoundary>
      <App />
    </ErrorBoundary>
  </StrictMode>,
)
