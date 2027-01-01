import { useEffect, useRef, useState, type FormEvent } from 'react'
import axios from 'axios'
import brandLogo from './assets/aks-visionx-logo.png'
import {
  BrowserRouter,
  HashRouter,
  Navigate,
  Route,
  Routes,
} from 'react-router-dom'
import { configureApiOrigin, getSavedApiOrigin } from './services/apiOrigin'

import './App.css'

import DashboardLayout from './layouts/DashboardLayout'

import Overview from './pages/Overview'
import Cameras from './pages/Cameras'
import TrafficMonitor from './pages/TrafficMonitor'
import Tracking from './pages/Tracking'
import Detections from './pages/Detections'
import Events from './pages/Events'
import Alerts from './pages/Alerts'
import Persons from './pages/Persons'
import Vehicles from './pages/Vehicles'
import ANPR from './pages/ANPR'
import Settings from './pages/Settings'
import Recordings from './pages/Recordings'
import CCTVGuide from './pages/CCTVGuide'

const API = '/api'

type GoogleCredentialResponse = {
  credential: string
}

declare global {
  interface Window {
    google?: {
      accounts: {
        id: {
          initialize: (options: {
            client_id: string
            callback: (response: GoogleCredentialResponse) => void
          }) => void
          renderButton: (
            element: HTMLElement,
            options: {
              theme: 'filled_black'
              size: 'large'
              shape: 'rectangular'
              text: 'continue_with'
              width: number
            },
          ) => void
        }
      }
    }
  }
}

function Login({
  onLogin,
}: {
  onLogin: (token: string) => void
}) {
  const [mode, setMode] = useState<'login' | 'register'>('login')
  const [apiOrigin, setApiOrigin] = useState(getSavedApiOrigin())
  const [username, setUsername] = useState('')
  const [email, setEmail] = useState('')
  const [organizationName, setOrganizationName] = useState('')
  const [password, setPassword] = useState('')
  const [passwordConfirmation, setPasswordConfirmation] = useState('')
  const [googleClientId, setGoogleClientId] = useState('')
  const [googleReady, setGoogleReady] = useState(false)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const googleButton = useRef<HTMLDivElement>(null)

  const completeSignIn = (accessToken: string) => {
    localStorage.setItem('aks_token', accessToken)
    onLogin(accessToken)
  }

  const authenticateWithGoogle = async (credential: string) => {
    setLoading(true)
    setError('')
    try {
      configureApiOrigin(apiOrigin)
      const response = await axios.post(`${API}/auth/google/`, {
        credential,
      })
      if (!response.data.access) {
        throw new Error('Google sign-in did not return an access token.')
      }
      completeSignIn(response.data.access)
    } catch (err: unknown) {
      setError(
        axios.isAxiosError(err)
          ? err.response?.data?.detail || 'Google sign-in could not be verified.'
          : err instanceof Error
            ? err.message
            : 'Google sign-in could not be verified.',
      )
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    let active = true
    axios.get(`${API}/auth/google/config/`)
      .then(({ data }) => {
        if (active && data.configured && data.client_id) {
          setGoogleClientId(data.client_id)
        }
      })
      .catch(() => {
        if (active) setGoogleClientId('')
      })
    return () => {
      active = false
    }
  }, [])

  useEffect(() => {
    if (!googleClientId || !googleButton.current) return
    let active = true
    const renderGoogleButton = () => {
      if (!active || !window.google || !googleButton.current) return
      window.google.accounts.id.initialize({
        client_id: googleClientId,
        callback: (response) => {
          if (response.credential) void authenticateWithGoogle(response.credential)
        },
      })
      window.google.accounts.id.renderButton(googleButton.current, {
        theme: 'filled_black',
        size: 'large',
        shape: 'rectangular',
        text: 'continue_with',
        width: Math.max(220, Math.min(360, googleButton.current.clientWidth)),
      })
      setGoogleReady(true)
    }

    const existingScript = document.querySelector<HTMLScriptElement>(
      'script[src="https://accounts.google.com/gsi/client"]',
    )
    if (window.google) {
      renderGoogleButton()
    } else if (existingScript) {
      existingScript.addEventListener('load', renderGoogleButton, { once: true })
    } else {
      const script = document.createElement('script')
      script.src = 'https://accounts.google.com/gsi/client'
      script.async = true
      script.defer = true
      script.addEventListener('load', renderGoogleButton, { once: true })
      script.addEventListener('error', () => {
        if (active) setError('Could not load Google sign-in. Check your internet connection.')
      }, { once: true })
      document.head.appendChild(script)
    }

    return () => {
      active = false
    }
  }, [googleClientId])

  const submitCredentials = async (event: FormEvent) => {
    event.preventDefault()
    setLoading(true)
    setError('')
    try {
      configureApiOrigin(apiOrigin)
      const response = mode === 'login'
        ? await axios.post(`${API}/auth/token/`, { username, password })
        : await axios.post(`${API}/auth/register/`, {
          username,
          email,
          organization_name: organizationName,
          password,
          password_confirmation: passwordConfirmation,
        })
      if (!response.data.access) {
        throw new Error('The server did not return an access token.')
      }
      completeSignIn(response.data.access)
    } catch (err: unknown) {
      setError(
        axios.isAxiosError(err)
          ? Object.values(err.response?.data || {}).flat().join(' ') ||
            (mode === 'login' ? 'Login failed. Check username and password.' : 'Account creation failed.')
          : err instanceof Error
            ? err.message
            : 'The request could not be completed.',
      )
    } finally {
      setLoading(false)
    }
  }

  return (
    <div className="login-page">
      <div className="login-card">
        <img
          className="login-brand-logo"
          src={brandLogo}
          alt="AKS VisionX AI Video Surveillance Platform"
        />

        <p className="subtitle">
          Intelligent Camera Monitoring & AI Surveillance
        </p>

        <label htmlFor="auth-api-origin">Server / Backend URL</label>
        <input
          id="auth-api-origin"
          value={apiOrigin}
          onChange={(event) => setApiOrigin(event.target.value)}
          placeholder="https://your-device.your-tailnet.ts.net"
          autoComplete="url"
          inputMode="url"
        />
        <p className="auth-note">
          Website or Android app: enter the Windows server's HTTPS address.
          Leave blank when opening the app directly on that server.
        </p>

        <div className="auth-tabs" role="tablist" aria-label="Account access">
          <button
            type="button"
            className={mode === 'login' ? 'auth-tab active' : 'auth-tab'}
            role="tab"
            aria-selected={mode === 'login'}
            onClick={() => { setMode('login'); setError('') }}
          >
            Sign In
          </button>
          <button
            type="button"
            className={mode === 'register' ? 'auth-tab active' : 'auth-tab'}
            role="tab"
            aria-selected={mode === 'register'}
            onClick={() => { setMode('register'); setError('') }}
          >
            Create Account
          </button>
        </div>

        <form onSubmit={submitCredentials}>
          <label htmlFor="auth-username">Username</label>
          <input id="auth-username" value={username} onChange={(e) => setUsername(e.target.value)} placeholder="Enter username" autoComplete="username" required />

          {mode === 'register' && (
            <>
              <label htmlFor="auth-email">Email</label>
              <input id="auth-email" value={email} onChange={(e) => setEmail(e.target.value)} type="email" placeholder="you@example.com" autoComplete="email" required />
              <label htmlFor="auth-organization">Organization / site name</label>
              <input id="auth-organization" value={organizationName} onChange={(e) => setOrganizationName(e.target.value)} placeholder="Your site name" required />
            </>
          )}

          <label htmlFor="auth-password">Password</label>
          <input
            id="auth-password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            type="password"
            placeholder="Enter password"
            autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
            required
          />

          {mode === 'register' && (
            <>
              <label htmlFor="auth-password-confirmation">Confirm password</label>
              <input id="auth-password-confirmation" value={passwordConfirmation} onChange={(e) => setPasswordConfirmation(e.target.value)} type="password" placeholder="Re-enter password" autoComplete="new-password" required />
              <p className="auth-note">Google accounts require a verified email address. Password registration does not send an email verification link.</p>
            </>
          )}

          {error && (
            <div className="alert error" role="alert">{error}</div>
          )}

          <button
            className="primary-button"
            disabled={loading}
            type="submit"
          >
            {loading ? 'Please wait...' : mode === 'login' ? 'Sign In' : 'Create Account'}
          </button>
        </form>

        <div className="auth-divider"><span>or</span></div>
        {googleClientId ? (
          <div className="google-signin">
            <div ref={googleButton} className="google-button-container" />
            {!googleReady && <span className="auth-note">Loading Google sign-in…</span>}
          </div>
        ) : (
          <div className="google-signin google-unavailable">
            <button type="button" className="google-unavailable-button" disabled>
              Continue with Google
            </button>
            <p className="auth-note">
              Configure GOOGLE_CLIENT_ID in backend\.env to enable Google sign-in.
            </p>
          </div>
        )}

        <div className="login-footer">
          AKS VisionX • Secure Monitoring Platform
        </div>
      </div>
    </div>
  )
}

function App() {
  const [token, setToken] = useState(
    localStorage.getItem('aks_token') || '',
  )

  const logout = () => {
    localStorage.removeItem('aks_token')
    setToken('')
  }

  const Router =
    import.meta.env.VITE_ROUTER_MODE === 'hash'
      ? HashRouter
      : BrowserRouter

  if (!token) {
    return <Login onLogin={setToken} />
  }

  return (
    <Router>
      <Routes>
        <Route
          element={
            <DashboardLayout onLogout={logout} />
          }
        >
          <Route path="/" element={<Overview token={token} />} />
          <Route path="/cameras" element={<Cameras />} />
          <Route path="/traffic" element={<TrafficMonitor />} />
          <Route path="/recordings" element={<Recordings />} />
          <Route path="/guide" element={<CCTVGuide />} />
          <Route path="/tracking" element={<Tracking />} />
          <Route path="/detections" element={<Detections />} />
          <Route path="/events" element={<Events />} />
          <Route path="/alerts" element={<Alerts />} />
          <Route path="/persons" element={<Persons />} />
          <Route path="/vehicles" element={<Vehicles />} />
          <Route path="/anpr" element={<ANPR />} />
          <Route path="/settings" element={<Settings />} />
        </Route>

        <Route
          path="*"
          element={<Navigate to="/" replace />}
        />
      </Routes>
    </Router>
  )
}

export default App
