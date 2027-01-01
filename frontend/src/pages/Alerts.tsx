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

function Alerts() {
  const token =
    localStorage.getItem('aks_token') || ''

  const [items, setItems] =
    useState<any[]>([])

  const [loading, setLoading] =
    useState(true)

  const [error, setError] =
    useState('')

  const [showForm, setShowForm] = useState(false)
  const [saving, setSaving] = useState(false)
  const [actionError, setActionError] = useState('')
  const [form, setForm] = useState({
    title: '',
    message: '',
    severity: 'MEDIUM',
  })

  const load = useCallback(async () => {
    setLoading(true)
    setError('')

    try {
      setItems(
        await getApiList(
          token,
          'alerts/',
        ),
      )
    } catch (err: any) {
      setError(
        err?.response?.data?.detail ||
          'Unable to load alerts.',
      )
    } finally {
      setLoading(false)
    }
  }, [token])

  useEffect(() => {
    void load()
  }, [load])

  const createAlert = async (event: React.FormEvent) => {
    event.preventDefault()
    setSaving(true)
    setActionError('')
    try {
      await createApiItem(token, 'alerts/', {
        title: form.title.trim(),
        message: form.message.trim(),
        severity: form.severity,
        source: 'SYSTEM',
      })
      setForm({ title: '', message: '', severity: 'MEDIUM' })
      setShowForm(false)
      await load()
    } catch (err: any) {
      setActionError(
        err?.response?.data?.detail ||
          Object.values(err?.response?.data || {}).flat().join(' ') ||
          'Unable to create alert. Check your operator permissions.',
      )
    } finally {
      setSaving(false)
    }
  }

  const updateAlertStatus = async (id: number, status: string) => {
    setActionError('')
    try {
      await updateApiItem(token, 'alerts/', id, { status })
      await load()
    } catch (err: any) {
      setActionError(
        err?.response?.data?.detail ||
          Object.values(err?.response?.data || {}).flat().join(' ') ||
          'Unable to update alert status.',
      )
    }
  }

  const active = items.filter(
    (item) =>
      item.status === 'NEW' ||
      item.status === 'ACKNOWLEDGED',
  )

  return (
    <div className="cameras-page">
      <div className="camera-page-header">
        <div>
          <h2>Alerts</h2>
          <p>
            Review and manage saved alerts. Automatic AI alert rules are not
            configured; manual alerts can be created by an operator.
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
            {showForm ? 'Cancel' : 'Create Alert'}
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
        <form className="camera-form" onSubmit={createAlert}>
          <div className="camera-form-header">
            <div>
              <h3>Create an alert</h3>
              <p>Manual alert entry; this is not an automatic AI alert.</p>
            </div>
          </div>
          <div className="camera-form-grid">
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
              Severity
              <select
                value={form.severity}
                onChange={(event) =>
                  setForm((current) => ({
                    ...current,
                    severity: event.target.value,
                  }))
                }
              >
                {['INFO', 'LOW', 'MEDIUM', 'HIGH', 'CRITICAL'].map(
                  (severity) => (
                    <option key={severity} value={severity}>
                      {severity}
                    </option>
                  ),
                )}
              </select>
            </label>
            <label>
              Message
              <input
                value={form.message}
                onChange={(event) =>
                  setForm((current) => ({
                    ...current,
                    message: event.target.value,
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
          <button className="camera-add-button" disabled={saving}>
            {saving ? 'Saving…' : 'Save Alert'}
          </button>
        </form>
      )}

      <div className="camera-summary">
        <div>
          <span>Total Alerts</span>
          <strong>{items.length}</strong>
        </div>

        <div>
          <span>Active</span>
          <strong className="summary-online">
            {active.length}
          </strong>
        </div>
      </div>

      {actionError && !showForm && (
        <div className="camera-alert error" role="alert">
          {actionError}
        </div>
      )}

      {loading ? (
        <div className="camera-empty">
          Loading alerts...
        </div>
      ) : error ? (
        <div className="camera-alert error">
          {error}
        </div>
      ) : items.length === 0 ? (
        <div className="camera-empty">
          <div className="camera-empty-icon">
            !
          </div>

          <h3>
            No alerts
          </h3>

          <p>
            No security alerts are currently
            stored in the system.
          </p>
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
                        `Alert #${item.id}`}
                    </h3>

                    <small>
                      {item.source ||
                        'SYSTEM'}
                    </small>
                  </div>

                  <span className="running-state running">
                    {item.severity ||
                      'INFO'}
                  </span>
                </div>

                <div className="camera-meta">
                  <div>
                    <span>Status</span>
                    <strong>
                      {item.status || 'NEW'}
                    </strong>
                  </div>

                  <div>
                    <span>Camera</span>
                    <strong>
                      {item.camera ?? '—'}
                    </strong>
                  </div>

                  <div>
                    <span>Created</span>
                    <strong>
                      {item.created_at
                        ? new Date(
                            item.created_at,
                          ).toLocaleString()
                        : '—'}
                    </strong>
                  </div>
                </div>

                {item.message && (
                  <div className="camera-test-result">
                    {item.message}
                  </div>
                )}
                <div className="camera-header-actions">
                  {item.status === 'NEW' && (
                    <button
                      className="camera-status-button"
                      onClick={() =>
                        void updateAlertStatus(
                          item.id,
                          'ACKNOWLEDGED',
                        )
                      }
                    >
                      Acknowledge
                    </button>
                  )}
                  {item.status === 'ACKNOWLEDGED' && (
                    <button
                      className="camera-status-button"
                      onClick={() =>
                        void updateAlertStatus(item.id, 'RESOLVED')
                      }
                    >
                      Resolve
                    </button>
                  )}
                  {['NEW', 'ACKNOWLEDGED'].includes(item.status) && (
                    <button
                      className="camera-status-button"
                      onClick={() =>
                        void updateAlertStatus(item.id, 'DISMISSED')
                      }
                    >
                      Dismiss
                    </button>
                  )}
                </div>
              </div>
            </article>
          ))}
        </div>
      )}
    </div>
  )
}

export default Alerts
