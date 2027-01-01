import {
  useCallback,
  useEffect,
  useState,
} from 'react'

import {
  getApiList,
  createApiItem,
  updateApiItem,
} from '../services/apiService'
import { getCameras } from '../services/cameraService'
import type { Camera } from '../types/camera'

function Events() {
  const token =
    localStorage.getItem('aks_token') || ''

  const [items, setItems] =
    useState<any[]>([])

  const [loading, setLoading] =
    useState(true)

  const [error, setError] =
    useState('')

  const [cameras, setCameras] = useState<Camera[]>([])
  const [showForm, setShowForm] = useState(false)
  const [saving, setSaving] = useState(false)
  const [actionError, setActionError] = useState('')
  const [form, setForm] = useState({
    camera: '',
    event_type: 'TRAFFIC',
    title: '',
    description: '',
  })

  const load = useCallback(async () => {
    setLoading(true)
    setError('')

    try {
      const [eventItems, cameraItems] = await Promise.all([
        getApiList(
          token,
          'events/',
        ),
        getCameras(token),
      ])
      setItems(eventItems)
      setCameras(cameraItems)
    } catch (err: any) {
      setError(
        err?.response?.data?.detail ||
          'Unable to load events.',
      )
    } finally {
      setLoading(false)
    }
  }, [token])

  useEffect(() => {
    void load()
  }, [load])

  const createEvent = async (event: React.FormEvent) => {
    event.preventDefault()
    setSaving(true)
    setActionError('')
    try {
      await createApiItem(token, 'events/', {
        camera: Number(form.camera),
        event_type: form.event_type,
        title: form.title.trim(),
        description: form.description.trim(),
        occurred_at: new Date().toISOString(),
      })
      setForm({
        camera: '',
        event_type: 'TRAFFIC',
        title: '',
        description: '',
      })
      setShowForm(false)
      await load()
    } catch (err: any) {
      setActionError(
        err?.response?.data?.detail ||
          Object.values(err?.response?.data || {}).flat().join(' ') ||
          'Unable to save the event. Check your operator permissions.',
      )
    } finally {
      setSaving(false)
    }
  }

  const updateEventStatus = async (
    eventId: number,
    status: string,
  ) => {
    setActionError('')
    try {
      await updateApiItem(token, 'events/', eventId, { status })
      await load()
    } catch (err: any) {
      setActionError(
        err?.response?.data?.detail ||
          Object.values(err?.response?.data || {}).flat().join(' ') ||
          'Unable to update event status.',
      )
    }
  }

  return (
    <div className="cameras-page">
      <div className="camera-page-header">
        <div>
          <h2>Security Events</h2>
          <p>
            Review saved security events. Event records can be created manually;
            automatic event generation is not configured.
          </p>
        </div>

        <div className="camera-header-actions">
          <button
            className="camera-add-button"
            onClick={() => {
              setShowForm((current) => !current)
              setActionError('')
            }}
          >
            {showForm ? 'Cancel' : 'Create Event'}
          </button>
          <button
            className="camera-refresh-button"
            onClick={() => void load()}
          >
            Refresh
          </button>
        </div>
      </div>

      {showForm && (
        <form className="camera-form" onSubmit={createEvent}>
          <div className="camera-form-header">
            <div>
              <h3>Record an event</h3>
              <p>Manual event entry; this does not represent an AI detection.</p>
            </div>
          </div>
          <div className="camera-form-grid">
            <label>
              Camera
              <select
                required
                value={form.camera}
                onChange={(event) =>
                  setForm((current) => ({
                    ...current,
                    camera: event.target.value,
                  }))
                }
              >
                <option value="">Select a camera</option>
                {cameras.map((camera) => (
                  <option key={camera.id} value={camera.id}>
                    {camera.name}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Event type
              <select
                value={form.event_type}
                onChange={(event) =>
                  setForm((current) => ({
                    ...current,
                    event_type: event.target.value,
                  }))
                }
              >
                {[
                  'TRAFFIC',
                  'MOTION',
                  'PERSON',
                  'VEHICLE',
                  'ANPR',
                  'INTRUSION',
                  'LINE_CROSSING',
                  'LOITERING',
                  'OBJECT',
                  'AUDIO',
                  'CAMERA_OFFLINE',
                  'SYSTEM',
                  'OTHER',
                ].map((type) => (
                  <option key={type} value={type}>{type}</option>
                ))}
              </select>
            </label>
            <label>
              Title
              <input
                required
                maxLength={255}
                value={form.title}
                onChange={(event) =>
                  setForm((current) => ({
                    ...current,
                    title: event.target.value,
                  }))
                }
              />
            </label>
            <label>
              Description
              <input
                value={form.description}
                onChange={(event) =>
                  setForm((current) => ({
                    ...current,
                    description: event.target.value,
                  }))
                }
              />
            </label>
          </div>
          {actionError && (
            <div className="camera-alert error" role="alert">
              {actionError}
            </div>
          )}
          <button className="camera-add-button" disabled={saving || !cameras.length}>
            {saving ? 'Saving…' : 'Save Event'}
          </button>
          {!cameras.length && <p>Add a camera before recording an event.</p>}
        </form>
      )}

      <div className="camera-summary">
        <div>
          <span>Total Events</span>
          <strong>{items.length}</strong>
        </div>
      </div>

      {actionError && !showForm && (
        <div className="camera-alert error" role="alert">
          {actionError}
        </div>
      )}

      {loading ? (
        <div className="camera-empty">
          Loading events...
        </div>
      ) : error ? (
        <div className="camera-alert error">
          {error}
        </div>
      ) : items.length === 0 ? (
        <div className="camera-empty">
          No security events recorded.
        </div>
      ) : (
        <div className="camera-grid-new">
          {items.map((item) => (
            <article
              key={item.id}
              className="camera-card-new"
            >
              <div className="camera-card-body">
                <div className="camera-name-row">
                  <div>
                    <h3>
                      {item.title ||
                        item.event_type ||
                        `Event #${item.id}`}
                    </h3>

                    <small>
                      Event #{item.id}
                    </small>
                  </div>

                  <span className="running-state running">
                    {item.status || 'NEW'}
                  </span>
                </div>

                <div className="camera-meta">
                  <div>
                    <span>Type</span>
                    <strong>
                      {item.event_type || '—'}
                    </strong>
                  </div>

                  <div>
                    <span>Camera</span>
                    <strong>
                      {item.camera ?? '—'}
                    </strong>
                  </div>

                  <div>
                    <span>Confidence</span>
                    <strong>
                      {item.confidence == null
                        ? '—'
                        : `${(
                            Number(item.confidence) > 1
                              ? Number(item.confidence)
                              : Number(item.confidence) * 100
                          ).toFixed(1)}%`}
                    </strong>
                  </div>

                  <div>
                    <span>Occurred</span>
                    <strong>
                      {item.occurred_at
                        ? new Date(
                            item.occurred_at,
                          ).toLocaleString()
                        : '—'}
                    </strong>
                  </div>
                </div>

                <div className="camera-header-actions">
                  {item.status === 'NEW' && (
                    <button
                      className="camera-status-button"
                      onClick={() =>
                        void updateEventStatus(item.id, 'ACKNOWLEDGED')
                      }
                    >
                      Acknowledge
                    </button>
                  )}
                  {item.status === 'ACKNOWLEDGED' && (
                    <button
                      className="camera-status-button"
                      onClick={() =>
                        void updateEventStatus(item.id, 'RESOLVED')
                      }
                    >
                      Resolve
                    </button>
                  )}
                  {['NEW', 'ACKNOWLEDGED'].includes(item.status) && (
                    <button
                      className="camera-status-button"
                      onClick={() =>
                        void updateEventStatus(item.id, 'DISMISSED')
                      }
                    >
                      Dismiss
                    </button>
                  )}
                </div>

                {item.description && (
                  <div className="camera-test-result">
                    {item.description}
                  </div>
                )}
              </div>
            </article>
          ))}
        </div>
      )}
    </div>
  )
}

export default Events
