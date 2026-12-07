import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { BrowserRouter } from 'react-router'

import './auth/configureAmplify'
import { AccuracySessionProvider } from './accuracy/AccuracySessionContext'
import { AuthProvider } from './auth/AuthContext'
import { ConfidenceSessionProvider } from './confidence/ConfidenceSessionContext'
import App from './App'
import './index.css'

createRoot(
  document.getElementById('root')!,
).render(
  <StrictMode>
    <AuthProvider>
      <AccuracySessionProvider>
        <ConfidenceSessionProvider>
          <BrowserRouter>
            <App />
          </BrowserRouter>
        </ConfidenceSessionProvider>
      </AccuracySessionProvider>
    </AuthProvider>
  </StrictMode>,
)
