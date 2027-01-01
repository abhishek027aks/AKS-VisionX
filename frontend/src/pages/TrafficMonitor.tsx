import {
  useCallback,
  useEffect,
  useState,
} from 'react'
import { Link } from 'react-router-dom'

import { getApiList } from '../services/apiService'
import {
  getCameraLiveToken,
  getCameras,
} from '../services/cameraService'
import { getApiOrigin } from '../services/apiOrigin'
import type { Camera } from '../types/camera'
import './TrafficMonitor.css'

type TrafficEvent = {
  id: number
  title?: string
  event_type?: string
  status?: string
  camera?: number
  description?: string
  confidence?: number | string | null
  occurred_at?: string | null
}

function formatDate(value?: string | null) {
  if (!value) return '—'
  const date = new Date(value)
  return Number.isNaN(date.getTime())
    ? '—'
    : date.toLocaleString()
}

function TrafficMonitor() {
  const token = localStorage.getItem('aks_token') || ''
  const [cameras, setCameras] = useState<Camera[]>([])
  const [events, setEvents] = useState<TrafficEvent[]>([])
  const [liveTokens, setLiveTokens] = useState<Record<number, string>>({})
  const [feedErrors, setFeedErrors] = useState<Record<number, string>>({})
  const [cameraError, setCameraError] = useState('')
  const [eventError, setEventError] = useState('')
  const [loading, setLoading] = useState(true)

  const loadMonitor = useCallback(async () => {
    setLoading(true)
    setCameraError('')
    setEventError('')
    const [cameraResult, eventResult] = await Promise.allSettled([
      getCameras(token),
      getApiList(token, 'events/?event_type=TRAFFIC'),
    ])

    if (cameraResult.status === 'fulfilled') {
      const available = cameraResult.value.filter(
        (camera) => camera.enabled !== false,
      )
      setCameras(available)
      setFeedErrors({})

      const tokenResults = await Promise.allSettled(
        available.map(async (camera) => ({
          cameraId: camera.id,
          token: (await getCameraLiveToken(token, camera.id)).token,
        })),
      )
      const nextTokens: Record<number, string> = {}
      const nextErrors: Record<number, string> = {}
      tokenResults.forEach((result, index) => {
        const camera = available[index]
        if (result.status === 'fulfilled') {
          nextTokens[result.value.cameraId] = result.value.token
        } else {
          nextErrors[camera.id] = 'Live access could not be obtained.'
        }
      })
      setLiveTokens(nextTokens)
      setFeedErrors(nextErrors)
    } else {
      setCameraError('Unable to load cameras. Check the API connection and try again.')
      setCameras([])
      setLiveTokens({})
    }

    if (eventResult.status === 'fulfilled') {
      setEvents(eventResult.value as TrafficEvent[])
    } else {
      setEventError('Unable to load saved traffic events.')
      setEvents([])
    }
    setLoading(false)
  }, [token])

  useEffect(() => {
    void loadMonitor()
  }, [loadMonitor])

  const onlineCount = cameras.filter(
    (camera) =>
      camera.status?.toUpperCase() === 'ONLINE' ||
      camera.running === true,
  ).length

  const backendOrigin = getApiOrigin()

  const liveUrl = (camera: Camera) => {
    const liveToken = liveTokens[camera.id]
    if (!liveToken) return ''
    const overlay = camera.ai_supported ? '1' : '0'
    return `${backendOrigin}/api/cameras/${camera.id}/live/?access_token=${encodeURIComponent(
      liveToken,
    )}&ai_overlay=${overlay}`
  }

  if (!token) {
    return (
      <div className="traffic-page">
        <div className="traffic-empty-state">
          <h2>Sign in required</h2>
          <p>Sign in to view traffic monitoring.</p>
        </div>
      </div>
    )
  }

  return (
    <main className="traffic-page">
      <header className="traffic-header">
        <div>
          <p className="traffic-eyebrow">AKS VISIONX · VIDEO ANALYTICS</p>
          <h1>Traffic Monitor</h1>
          <p className="traffic-subtitle">
            Live camera feeds and saved traffic events for your organization.
          </p>
        </div>
        <div className="traffic-header-actions">
          <span className="traffic-model-status" role="status">
            PPE MODELS NOT CONFIGURED
          </span>
          <button
            type="button"
            className="traffic-refresh"
            onClick={() => void loadMonitor()}
            disabled={loading}
          >
            {loading ? 'Refreshing…' : 'Refresh'}
          </button>
        </div>
      </header>

      <section className="traffic-model-notice" aria-live="polite">
        <strong>Helmet and seatbelt detection is disabled.</strong>
        <span>
          This installation has no compatible PPE-trained model. The general
          object detector cannot confirm helmet or seatbelt use, so violation
          counts are not shown and no PPE violation events are generated.
        </span>
      </section>

      <section className="traffic-summary" aria-label="Traffic monitoring status">
        <article className="traffic-stat">
          <span>Online cameras</span>
          <strong>{onlineCount}<small> / {cameras.length}</small></strong>
        </article>
        <article className="traffic-stat traffic-stat-disabled">
          <span>Helmet violations</span>
          <strong>—</strong>
          <small>Model required</small>
        </article>
        <article className="traffic-stat traffic-stat-disabled">
          <span>Seatbelt violations</span>
          <strong>—</strong>
          <small>Model required</small>
        </article>
        <article className="traffic-stat">
          <span>Saved traffic events</span>
          <strong>{events.length}</strong>
        </article>
      </section>

      <div className="traffic-dashboard-grid">
        <section className="traffic-feeds-section">
          <div className="traffic-section-heading">
            <div>
              <h2>Live cameras</h2>
              <p>Existing general-object overlays are not PPE detections.</p>
            </div>
            <Link to="/cameras">Camera controls</Link>
          </div>

          {cameraError && (
            <div className="traffic-inline-error" role="alert">
              {cameraError}
            </div>
          )}

          {!cameraError && !loading && cameras.length === 0 && (
            <div className="traffic-empty-state">
              <h3>No cameras configured</h3>
              <p>Add or auto-discover a camera to see live feeds here.</p>
              <Link to="/cameras">Open Live Cameras</Link>
            </div>
          )}

          <div className="traffic-feed-grid">
            {cameras.map((camera) => (
              <article className="traffic-feed-card" key={camera.id}>
                <div className="traffic-feed-image">
                  {liveTokens[camera.id] ? (
                    <img
                      src={liveUrl(camera)}
                      alt={`${camera.name} live camera feed`}
                      onError={() =>
                        setFeedErrors((current) => ({
                          ...current,
                          [camera.id]: 'Live stream is unavailable.',
                        }))
                      }
                    />
                  ) : (
                    <div className="traffic-feed-placeholder">
                      {feedErrors[camera.id] || 'Connecting to live stream…'}
                    </div>
                  )}
                  {liveTokens[camera.id] && feedErrors[camera.id] && (
                    <div className="traffic-feed-error">
                      {feedErrors[camera.id]}
                    </div>
                  )}
                  <span className="traffic-feed-live">
                    {camera.status?.toUpperCase() === 'ONLINE' ? 'ONLINE' : 'CAMERA'}
                  </span>
                </div>
                <div className="traffic-feed-caption">
                  <strong>{camera.name}</strong>
                  <span>
                    {camera.ai_supported
                      ? 'General object overlay'
                      : 'AI overlay off'}
                  </span>
                </div>
              </article>
            ))}
          </div>
        </section>

        <aside className="traffic-events-panel">
          <div className="traffic-section-heading">
            <div>
              <h2>Traffic events</h2>
              <p>Real records saved in Events.</p>
            </div>
            <Link to="/events">All events</Link>
          </div>

          {eventError ? (
            <div className="traffic-inline-error" role="alert">
              {eventError}
            </div>
          ) : loading ? (
            <div className="traffic-empty-state">Loading traffic events…</div>
          ) : events.length === 0 ? (
            <div className="traffic-empty-state">
              <h3>No saved traffic events</h3>
              <p>
                PPE violation events will appear after compatible detection
                models are supplied and configured.
              </p>
            </div>
          ) : (
            <div className="traffic-event-list">
              {events.slice(0, 12).map((event) => (
                <article className="traffic-event" key={event.id}>
                  <div className="traffic-event-title-row">
                    <strong>{event.title || `Traffic event #${event.id}`}</strong>
                    <span>{event.status || 'NEW'}</span>
                  </div>
                  {event.description && <p>{event.description}</p>}
                  <div className="traffic-event-meta">
                    <span>Camera {event.camera ?? '—'}</span>
                    <time>{formatDate(event.occurred_at)}</time>
                  </div>
                </article>
              ))}
            </div>
          )}
        </aside>
      </div>
    </main>
  )
}

export default TrafficMonitor
