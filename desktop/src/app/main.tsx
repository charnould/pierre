import '../globals.css'
import { createRoot } from 'react-dom/client'

import '@/shared/types/window-api'

import { App } from './app'
import { AppErrorBoundary } from './app-error-boundary'

const container = document.getElementById('root')!
createRoot(container).render(
  <AppErrorBoundary>
    <App />
  </AppErrorBoundary>
)
