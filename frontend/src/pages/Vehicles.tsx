import {
  useCallback,
  useEffect,
  useState,
  type FormEvent,
} from 'react'

import {
  createApiItem,
  deleteApiItem,
  getApiList,
  updateApiItem,
} from '../services/apiService'

function Vehicles() {
  const token =
    localStorage.getItem('aks_token') || ''

  const [items, setItems] =
    useState<any[]>([])

  const [loading, setLoading] =
    useState(true)

  const [error, setError] =
    useState('')

  const [formOpen, setFormOpen] = useState(false)
  const [saving, setSaving] = useState(false)
  const [actionError, setActionError] = useState('')
  const [editingId, setEditingId] = useState<number | null>(null)
  const [form, setForm] = useState({
    name: '',
    category: 'OTHER',
    vehicle_type: 'CAR',
    registration_number: '',
    is_known: true,
    is_active: true,
    notes: '',
  })

  const load = useCallback(async () => {
    setLoading(true)
    setError('')

    try {
      setItems(
        await getApiList(
          token,
          'vehicles/',
        ),
      )
    } catch (err: any) {
      setError(
        err?.response?.data?.detail ||
          'Unable to load vehicles.',
      )
    } finally {
      setLoading(false)
    }
  }, [token])

  useEffect(() => {
    void load()
  }, [load])

  const resetForm = () => {
    setForm({
      name: '',
      category: 'OTHER',
      vehicle_type: 'CAR',
      registration_number: '',
      is_known: true,
      is_active: true,
      notes: '',
    })
    setEditingId(null)
    setFormOpen(false)
    setActionError('')
  }

  const saveProfile = async (event: FormEvent) => {
    event.preventDefault()
    setSaving(true)
    setActionError('')
    try {
      if (editingId === null) {
        await createApiItem(token, 'vehicles/', form)
      } else {
        await updateApiItem(token, 'vehicles/', editingId, form)
      }
      resetForm()
      await load()
    } catch (err: any) {
      setActionError(
        err?.response?.data?.detail ||
          Object.values(err?.response?.data || {}).flat().join(' ') ||
          'Unable to save vehicle profile. Check your operator permissions.',
      )
    } finally {
      setSaving(false)
    }
  }

  const editProfile = (item: any) => {
    setEditingId(item.id)
    setForm({
      name: item.name || '',
      category: item.category || 'OTHER',
      vehicle_type: item.vehicle_type || 'CAR',
      registration_number: item.registration_number || '',
      is_known: item.is_known === true,
      is_active: item.is_active !== false,
      notes: item.notes || '',
    })
    setActionError('')
    setFormOpen(true)
  }

  const removeProfile = async (item: any) => {
    if (!window.confirm(`Delete vehicle profile "${item.name}"?`)) return
    setActionError('')
    try {
      await deleteApiItem(token, 'vehicles/', item.id)
      await load()
    } catch (err: any) {
      setActionError(
        err?.response?.data?.detail ||
          'Unable to delete vehicle profile. Admin permission may be required.',
      )
    }
  }

  return (
    <div className="cameras-page">
      <div className="camera-page-header">
        <div>
          <h2>Vehicles</h2>
          <p>
            Manually managed vehicle profiles. Number-plate candidates can be
            reviewed and saved from ANPR Plates.
          </p>
        </div>

        <div className="camera-header-actions">
          <button
            className="camera-add-button"
            onClick={() => {
              if (formOpen) resetForm()
              else {
                setActionError('')
                setFormOpen(true)
              }
            }}
          >
            {formOpen ? 'Cancel' : 'Add Vehicle'}
          </button>
          <button
            className="camera-refresh-button"
            onClick={() => void load()}
          >
            Refresh
          </button>
        </div>
      </div>

      {formOpen && (
        <form className="camera-form" onSubmit={saveProfile}>
          <div className="camera-form-header">
            <div>
              <h3>{editingId === null ? 'Add vehicle profile' : 'Edit vehicle profile'}</h3>
              <p>Profiles are manually managed; this does not identify a vehicle from video.</p>
            </div>
          </div>
          <div className="camera-form-grid">
            <label>
              Name
              <input
                required
                maxLength={200}
                value={form.name}
                onChange={(event) =>
                  setForm((current) => ({ ...current, name: event.target.value }))
                }
              />
            </label>
            <label>
              Vehicle type
              <select
                value={form.vehicle_type}
                onChange={(event) =>
                  setForm((current) => ({ ...current, vehicle_type: event.target.value }))
                }
              >
                {['CAR', 'MOTORCYCLE', 'SCOOTER', 'TRUCK', 'BUS', 'OTHER'].map((value) => (
                  <option key={value} value={value}>{value}</option>
                ))}
              </select>
            </label>
            <label>
              Category
              <select
                value={form.category}
                onChange={(event) =>
                  setForm((current) => ({ ...current, category: event.target.value }))
                }
              >
                {['PERSONAL', 'FAMILY', 'EMPLOYEE', 'VISITOR', 'OTHER'].map((value) => (
                  <option key={value} value={value}>{value}</option>
                ))}
              </select>
            </label>
            <label>
              Registration number
              <input
                maxLength={50}
                value={form.registration_number}
                onChange={(event) =>
                  setForm((current) => ({
                    ...current,
                    registration_number: event.target.value,
                  }))
                }
              />
            </label>
            <label>
              Known profile
              <select
                value={String(form.is_known)}
                onChange={(event) =>
                  setForm((current) => ({
                    ...current,
                    is_known: event.target.value === 'true',
                  }))
                }
              >
                <option value="true">Known</option>
                <option value="false">Unknown</option>
              </select>
            </label>
            <label>
              Active
              <select
                value={String(form.is_active)}
                onChange={(event) =>
                  setForm((current) => ({
                    ...current,
                    is_active: event.target.value === 'true',
                  }))
                }
              >
                <option value="true">Active</option>
                <option value="false">Inactive</option>
              </select>
            </label>
            <label>
              Notes
              <input
                value={form.notes}
                onChange={(event) =>
                  setForm((current) => ({ ...current, notes: event.target.value }))
                }
              />
            </label>
          </div>
          {actionError && <div className="camera-alert error" role="alert">{actionError}</div>}
          <button className="camera-add-button" disabled={saving}>
            {saving ? 'Saving…' : 'Save Profile'}
          </button>
        </form>
      )}
      {actionError && !formOpen && <div className="camera-alert error" role="alert">{actionError}</div>}

      <div className="camera-summary">
        <div>
          <span>Vehicle Profiles</span>
          <strong>{items.length}</strong>
        </div>

        <div>
          <span>Known</span>
          <strong>
            {
              items.filter(
                (item) =>
                  item.is_known === true,
              ).length
            }
          </strong>
        </div>

        <div>
          <span>Active</span>
          <strong>
            {
              items.filter(
                (item) =>
                  item.is_active !== false,
              ).length
            }
          </strong>
        </div>
      </div>

      {loading ? (
        <div className="camera-empty">
          Loading vehicles...
        </div>
      ) : error ? (
        <div className="camera-alert error">
          {error}
        </div>
      ) : items.length === 0 ? (
        <div className="camera-empty">
          No vehicle profiles available.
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
                      {item.name ||
                        `Vehicle #${item.id}`}
                    </h3>

                    <small>
                      Vehicle ID: {item.id}
                    </small>
                  </div>

                  <span className="running-state running">
                    {item.is_known
                      ? 'KNOWN'
                      : 'UNKNOWN'}
                  </span>
                </div>

                <div className="camera-meta">
                  <div>
                    <span>Type</span>
                    <strong>
                      {item.vehicle_type || '—'}
                    </strong>
                  </div>

                  <div>
                    <span>Registration</span>
                    <strong>
                      {item.registration_number ||
                        '—'}
                    </strong>
                  </div>

                  <div>
                    <span>Category</span>
                    <strong>
                      {item.category || '—'}
                    </strong>
                  </div>

                  <div>
                    <span>Status</span>
                    <strong>
                      {item.is_active
                        ? 'Active'
                        : 'Inactive'}
                    </strong>
                  </div>
                </div>

                <div className="camera-header-actions">
                  <button
                    className="camera-status-button"
                    onClick={() => editProfile(item)}
                  >
                    Edit
                  </button>
                  <button
                    className="camera-status-button"
                    onClick={() => void removeProfile(item)}
                  >
                    Delete
                  </button>
                </div>
              </div>
            </article>
          ))}
        </div>
      )}
    </div>
  )
}

export default Vehicles
