import { useCallback, useEffect, useMemo, useState } from 'react'

import { createApiItem, getApiList } from '../services/apiService'
import { getCameraStatus, getCameras } from '../services/cameraService'
import type { Camera, CameraStatus } from '../types/camera'

type PlateRead = {
  id: number
  camera: number
  camera_name: string
  vehicle_profile: number | null
  vehicle_name: string | null
  plate_number: string
  confidence: number | string
  tracking_id: string
  status: 'PENDING' | 'CONFIRMED' | 'REJECTED'
  first_seen_at: string
  last_seen_at: string
}

function ANPR() {
  const token = localStorage.getItem('aks_token') || ''
  const [cameras, setCameras] = useState<Camera[]>([])
  const [cameraStatuses, setCameraStatuses] = useState<Record<number, CameraStatus>>({})
  const [reads, setReads] = useState<PlateRead[]>([])
  const [filter, setFilter] = useState('PENDING')
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [actionError, setActionError] = useState('')
  const [reviewingId, setReviewingId] = useState<number | null>(null)

  const load = useCallback(async () => {
    setLoading(true)
    setError('')
    try {
      const [plateReads, cameraItems] = await Promise.all([
        getApiList(token, 'anpr/reads/'),
        getCameras(token),
      ])
      setReads(plateReads)
      setCameras(cameraItems)
      const statuses = await Promise.allSettled(
        cameraItems.map(async (camera) => ({
          id: camera.id,
          status: await getCameraStatus(token, camera.id),
        })),
      )
      setCameraStatuses(
        Object.fromEntries(
          statuses.flatMap((result) =>
            result.status === 'fulfilled'
              ? [[result.value.id, result.value.status]]
              : [],
          ),
        ),
      )
    } catch (err: any) {
      setError(
        err?.response?.data?.detail || 'Unable to load ANPR data.',
      )
    } finally {
      setLoading(false)
    }
  }, [token])

  useEffect(() => {
    void load()
    const timer = window.setInterval(() => void load(), 5000)
    return () => window.clearInterval(timer)
  }, [load])

  const visibleReads = useMemo(
    () => filter === 'ALL'
      ? reads
      : reads.filter((read) => read.status === filter),
    [filter, reads],
  )

  const review = async (id: number, decision: 'CONFIRM' | 'REJECT') => {
    setReviewingId(id)
    setActionError('')
    try {
      await createApiItem(token, `anpr/reads/${id}/review/`, { decision })
      await load()
    } catch (err: any) {
      setActionError(
        err?.response?.data?.detail ||
          Object.values(err?.response?.data || {}).flat().join(' ') ||
          'Unable to review this plate read.',
      )
    } finally {
      setReviewingId(null)
    }
  }

  const activeCameras = cameras.filter(
    (camera) => cameraStatuses[camera.id]?.running,
  ).length
  const pendingCount = reads.filter((read) => read.status === 'PENDING').length

  return (
    <div className="cameras-page">
      <div className="camera-page-header">
        <div>
          <h2>Indian Number Plate Recognition</h2>
          <p>
            OCR checks detected vehicle regions, saves valid Indian plate
            candidates, and waits for operator review before creating a vehicle profile.
          </p>
        </div>
        <div className="camera-header-actions">
          <button
            className="camera-refresh-button"
            onClick={() => void load()}
            disabled={loading}
          >
            {loading ? 'Loading…' : 'Refresh'}
          </button>
        </div>
      </div>

      <div className="camera-summary">
        <div><span>Running cameras</span><strong>{activeCameras}</strong></div>
        <div><span>Plate reads</span><strong>{reads.length}</strong></div>
        <div><span>Needs review</span><strong>{pendingCount}</strong></div>
      </div>

      <section className="camera-card-new">
        <div className="camera-card-body">
          <div className="camera-name-row"><h3>Camera ANPR status</h3></div>
          {cameras.length === 0 ? (
            <p>Add and start a camera to scan vehicle plates.</p>
          ) : (
            <div className="camera-grid-new">
              {cameras.map((camera) => {
                const status = cameraStatuses[camera.id]
                return (
                  <div key={camera.id} className="camera-test-result">
                    <strong>{camera.name}</strong>
                    <div>
                      Camera: {status?.running ? 'Running' : 'Stopped'}
                      {' • '}
                      ANPR: {status?.anpr_status || 'Waiting for vehicle'}
                    </div>
                    {status?.anpr_error && (
                      <div className="camera-alert error" role="status">
                        {status.anpr_error}
                      </div>
                    )}
                  </div>
                )
              })}
            </div>
          )}
          <p className="auth-note">
            First use downloads EasyOCR model files and needs internet access.
            Plate candidates are not treated as verified identities until reviewed.
          </p>
        </div>
      </section>

      {actionError && <div className="camera-alert error" role="alert">{actionError}</div>}
      {error && <div className="camera-alert error" role="alert">{error}</div>}

      <section className="camera-card-new">
        <div className="camera-card-body">
          <div className="camera-name-row">
            <h3>Saved plate reads</h3>
            <select
              aria-label="Filter plate reads"
              value={filter}
              onChange={(event) => setFilter(event.target.value)}
            >
              <option value="PENDING">Needs review</option>
              <option value="CONFIRMED">Confirmed</option>
              <option value="REJECTED">Rejected</option>
              <option value="ALL">All</option>
            </select>
          </div>
          {loading && reads.length === 0 ? (
            <p>Loading saved plate reads…</p>
          ) : visibleReads.length === 0 ? (
            <p>
              No {filter === 'ALL' ? '' : `${filter.toLowerCase()} `}plate reads.
              Start a camera with AI enabled; number-plate OCR runs only on detected vehicles.
            </p>
          ) : (
            <div style={{ overflowX: 'auto' }}>
              <table style={{ width: '100%', borderCollapse: 'collapse' }}>
                <thead>
                  <tr>
                    <th>Plate</th>
                    <th>Confidence</th>
                    <th>Camera</th>
                    <th>Last seen</th>
                    <th>Review</th>
                  </tr>
                </thead>
                <tbody>
                  {visibleReads.map((read) => (
                    <tr key={read.id}>
                      <td><strong>{read.plate_number}</strong></td>
                      <td>{(Number(read.confidence) * 100).toFixed(1)}%</td>
                      <td>{read.camera_name}</td>
                      <td>{new Date(read.last_seen_at).toLocaleString()}</td>
                      <td>
                        {read.status === 'PENDING' ? (
                          <div className="camera-header-actions">
                            <button
                              className="camera-status-button"
                              disabled={reviewingId === read.id}
                              onClick={() => void review(read.id, 'CONFIRM')}
                            >
                              {reviewingId === read.id ? 'Saving…' : 'Confirm & Save'}
                            </button>
                            <button
                              className="camera-status-button"
                              disabled={reviewingId === read.id}
                              onClick={() => void review(read.id, 'REJECT')}
                            >
                              Reject
                            </button>
                          </div>
                        ) : (
                          <span>{read.status}{read.vehicle_name ? ` • ${read.vehicle_name}` : ''}</span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </section>
    </div>
  )
}

export default ANPR
