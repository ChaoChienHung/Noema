import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { App } from './App.tsx'
import { connectApp, connectOffline } from './api.ts'
import { IN_APP } from './appMode.ts'
import { offline } from './offline.ts'
import './styles/tokens.css'
import './styles/app.css'

connectOffline(offline)
if (IN_APP) connectApp((await import('./appClient.ts')).appClient)

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
