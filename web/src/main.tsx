import { QueryClientProvider } from '@tanstack/react-query'
import { createRoot } from 'react-dom/client'
import { BrowserRouter } from 'react-router'
import { App } from './app.tsx'
import { applyLook, hydrate, qc } from './data.ts'
import './styles.css'

applyLook()
document.addEventListener('visibilitychange', () => (document.documentElement.dataset.hidden = document.hidden ? '1' : '0'))
// Saved data first, so the app opens on today even when the server is asleep.
await Promise.race([hydrate(), new Promise((ok) => setTimeout(ok, 1500))])
createRoot(document.getElementById('root')!).render(
  <QueryClientProvider client={qc}>
    <BrowserRouter>
      <App />
    </BrowserRouter>
  </QueryClientProvider>,
)
if (import.meta.env.PROD && 'serviceWorker' in navigator) void navigator.serviceWorker.register('/sw.js').catch(() => {})
