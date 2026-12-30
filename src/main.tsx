import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { App } from './App.tsx'
import { connectOffline } from './api.ts'
import { offline } from './offline.ts'
import './styles/tokens.css'
import './styles/app.css'

connectOffline(offline)

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
