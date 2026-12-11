import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import '@fontsource-variable/plus-jakarta-sans'
import '@fontsource-variable/dm-sans'
import '@fontsource-variable/jetbrains-mono'
import { App } from './App'
import './index.css'

async function bootstrap(): Promise<void> {
  // Development only: fake backend so the UI can run without the main-process handlers.
  if (import.meta.env.DEV && import.meta.env.VITE_MOCK_API === '1') {
    const { installMockApi } = await import('./dev/mockApi')
    installMockApi()
  }
  if (!window.api) {
    const { createWebApi } = await import('./lib/webApi')
    window.api = createWebApi()
  }
  createRoot(document.getElementById('root')!).render(
    <StrictMode>
      <App />
    </StrictMode>
  )
}

void bootstrap()
