import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type FormEvent,
} from 'react'
import {
  createCamera,
  deleteCamera,
  discoverNetworkCameras,
  discoverLocalCameras,
  discoverOnvifCameras,
  findRtspStream,
  getCameraLiveToken,
  getCameraStatus,
  getCameras,
  startCamera,
  stopCamera,
  testCameraConnection,
  testCameraStream,
  updateCamera,
  resolveOnvifStream,
  type CameraDiscoveryResult,
  moveCameraPTZ,
  detectCameraPTZ,
  getCameraPTZStatus,
  getCameraPTZPresets,
  stopCameraPTZ,
  homeCameraPTZ,
  gotoCameraPTZPreset,
  type CameraPayload,
  type PTZPreset,
} from '../services/cameraService'
import { getApiOrigin } from '../services/apiOrigin'
import type { Camera } from '../types/camera'
import './Cameras.css'

type DigitalView = {
  zoom: number
  panX: number
  panY: number
}

type PTZState = {
  supported: boolean
  onvif_supported: boolean
  ptz_supported: boolean
  detail?: string
  pan?: number | null
  tilt?: number | null
  zoom?: number | null
}

const DEFAULT_DIGITAL_VIEW: DigitalView = {
  zoom: 1,
  panX: 0,
  panY: 0,
}

type CameraFormState = CameraPayload & {
  password: string
  host: string
  port: number | null
  manufacturer: string
  model: string
}

const emptyCameraForm: CameraFormState = {
  name: '',
  main_stream_url: '',
  username: '',
  password: '',
  connection_type: 'RTSP',
  host: '',
  port: 554,
  manufacturer: '',
  model: '',
  onvif_supported: false,
  description: '',
  location: '',
  enabled: true,
  recording_enabled: true,
  ai_supported: true,
  rtsp_supported: true,
}

function getMainStreamUrl(camera: Camera) {
  return camera.main_stream?.url || ''
}

function Cameras() {
  const token = localStorage.getItem('aks_token') || ''

  const [cameras, setCameras] = useState<Camera[]>([])
  const [loading, setLoading] = useState(true)
  const [actionId, setActionId] = useState<number | null>(null)
  const [message, setMessage] = useState('')
  const [error, setError] = useState('')
  const [streamErrors, setStreamErrors] = useState<
    Record<number, boolean>
  >({})
  const [liveTokens, setLiveTokens] = useState<
    Record<number, string>
  >({})
  const [streamVersion, setStreamVersion] = useState<
    Record<number, number>
  >({})
  const [fullscreenId, setFullscreenId] = useState<
    number | null
  >(null)
  const [editingCamera, setEditingCamera] = useState<
    Camera | null
  >(null)
  const [showCameraForm, setShowCameraForm] = useState(false)
  const [form, setForm] = useState<CameraFormState>(
    emptyCameraForm,
  )
  const [savingCamera, setSavingCamera] = useState(false)
  const [discoveryDevices, setDiscoveryDevices] = useState<
    CameraDiscoveryResult[]
  >([])
  const [discoveryBusy, setDiscoveryBusy] = useState<
    'network' | 'onvif' | 'local' | null
  >(null)
  const [discoveryMessage, setDiscoveryMessage] = useState('')
  const [testingFormConnection, setTestingFormConnection] =
    useState(false)
  const [formTestResult, setFormTestResult] = useState('')
  const [testingId, setTestingId] = useState<number | null>(null)
  const [testResults, setTestResults] = useState<
    Record<number, string>
  >({})

  const [digitalView, setDigitalView] = useState<
    Record<number, DigitalView>
  >({})

  const [ptzStatus, setPtzStatus] = useState<
    Record<number, PTZState>
  >({})

  const [ptzPresets, setPtzPresets] = useState<
    Record<number, PTZPreset[]>
  >({})

  const [ptzBusy, setPtzBusy] = useState<
    Record<number, boolean>
  >({})
  const [ptzChecking, setPtzChecking] = useState<
    Record<number, boolean>
  >({})
  const ptzCheckedRef = useRef(new Set<number>())
  const ptzInFlightRef = useRef(new Set<number>())

  const previewRefs = useRef<
    Record<number, HTMLDivElement | null>
  >({})

  const dragRefs = useRef<
    Record<
      number,
      {
        startX: number
        startY: number
        panX: number
        panY: number
      }
    >
  >({})

  const clamp = (
    value: number,
    min: number,
    max: number,
  ) => Math.max(min, Math.min(max, value))

  const getDigitalView = (cameraId: number) =>
    digitalView[cameraId] || DEFAULT_DIGITAL_VIEW

  const setCameraDigitalView = (
    cameraId: number,
    next: Partial<DigitalView>,
  ) => {
    setDigitalView((current) => ({
      ...current,
      [cameraId]: {
        ...getDigitalView(cameraId),
        ...next,
      },
    }))
  }

  const zoomIn = (cameraId: number) => {
    const view = getDigitalView(cameraId)

    setCameraDigitalView(cameraId, {
      zoom: clamp(view.zoom + 0.25, 1, 4),
    })
  }

  const zoomOut = (cameraId: number) => {
    const view = getDigitalView(cameraId)

    const zoom = clamp(view.zoom - 0.25, 1, 4)

    setCameraDigitalView(cameraId, {
      zoom,
      panX:
        zoom === 1
          ? 0
          : view.panX,
      panY:
        zoom === 1
          ? 0
          : view.panY,
    })
  }

  const resetDigitalView = (cameraId: number) => {
    setCameraDigitalView(
      cameraId,
      DEFAULT_DIGITAL_VIEW,
    )
  }

  const ptzMove = async (
    cameraId: number,
    pan: number,
    tilt: number,
    zoom: number,
  ) => {
    setPtzBusy((current) => ({
      ...current,
      [cameraId]: true,
    }))

    try {
      await moveCameraPTZ(
        token,
        cameraId,
        pan,
        tilt,
        zoom,
        0.8,
      )
    } catch (err: any) {
      setError(
        err?.response?.data?.detail ||
          'PTZ movement failed.',
      )
    } finally {
      setPtzBusy((current) => ({
        ...current,
        [cameraId]: false,
      }))
    }
  }

  const ptzStop = async (
    cameraId: number,
  ) => {
    try {
      await stopCameraPTZ(
        token,
        cameraId,
      )
    } catch (err: any) {
      setError(
        err?.response?.data?.detail ||
          'Unable to stop PTZ.',
      )
    }
  }

  const ptzHome = async (
    cameraId: number,
  ) => {
    try {
      await homeCameraPTZ(
        token,
        cameraId,
      )
    } catch (err: any) {
      setError(
        err?.response?.data?.detail ||
          'Unable to move camera home.',
      )
    }
  }

  const ptzPreset = async (
    cameraId: number,
    presetToken: string,
  ) => {
    try {
      await gotoCameraPTZPreset(
        token,
        cameraId,
        presetToken,
      )
    } catch (err: any) {
      setError(
        err?.response?.data?.detail ||
          'Unable to move to preset.',
      )
    }
  }

  const checkCameraPTZ = useCallback(
    async (cameraId: number, retry = false) => {
      if (
        ptzInFlightRef.current.has(cameraId) ||
        (!retry && ptzCheckedRef.current.has(cameraId))
      ) {
        return
      }

      const camera = cameras.find((item) => item.id === cameraId)
      if (!camera) return

      ptzCheckedRef.current.add(cameraId)
      ptzInFlightRef.current.add(cameraId)
      setPtzChecking((current) => ({
        ...current,
        [cameraId]: true,
      }))

      try {
        const detection = camera.ptz_supported
          ? {
              onvif_supported: camera.onvif_supported === true,
              ptz_supported: true,
            }
          : await detectCameraPTZ(token, cameraId)

        if (!detection.ptz_supported) {
          setPtzStatus((current) => ({
            ...current,
            [cameraId]: {
              supported: false,
              onvif_supported: detection.onvif_supported,
              ptz_supported: false,
              detail:
                'Physical PTZ was not detected. Check ONVIF settings, camera credentials, and network access.',
            },
          }))
          setPtzPresets((current) => ({
            ...current,
            [cameraId]: [],
          }))
          setCameras((current) =>
            current.map((item) =>
              item.id === cameraId
                ? {
                    ...item,
                    onvif_supported: detection.onvif_supported,
                    ptz_supported: false,
                  }
                : item,
            ),
          )
          return
        }

        const [statusResult, presetsResult] = await Promise.allSettled([
          getCameraPTZStatus(token, cameraId),
          getCameraPTZPresets(token, cameraId),
        ])
        const currentStatus =
          statusResult.status === 'fulfilled'
            ? statusResult.value
            : null
        const currentPresets =
          presetsResult.status === 'fulfilled'
            ? presetsResult.value
            : null

        setPtzStatus((current) => ({
          ...current,
          [cameraId]: {
            ...(currentStatus || {}),
            onvif_supported: true,
            ptz_supported: true,
            supported: true,
            detail:
              statusResult.status === 'rejected'
                ? 'PTZ was detected, but its position could not be read.'
                : undefined,
          },
        }))
        setPtzPresets((current) => ({
          ...current,
          [cameraId]: currentPresets?.presets || [],
        }))
        setCameras((current) =>
          current.map((item) =>
            item.id === cameraId
              ? {
                  ...item,
                  onvif_supported: true,
                  ptz_supported: true,
                }
              : item,
          ),
        )
      } catch (err: any) {
        setPtzStatus((current) => ({
          ...current,
          [cameraId]: {
            supported: false,
            onvif_supported: camera.onvif_supported === true,
            ptz_supported: false,
            detail:
              err?.response?.data?.detail ||
              'Could not check physical PTZ. Verify the camera is reachable and try again.',
          },
        }))
      } finally {
        ptzInFlightRef.current.delete(cameraId)
        setPtzChecking((current) => ({
          ...current,
          [cameraId]: false,
        }))
      }
    },
    [cameras, token],
  )

  const loadCameras = useCallback(async () => {
    if (!token) return

    try {
      const data = await getCameras(token)
      setCameras(data)
      setError('')

    } catch (err: any) {
      console.error('CAMERA LOAD ERROR:', err)

      if (err?.response?.status === 401) {
        localStorage.removeItem('aks_token')
        window.location.reload()
        return
      }

      setError('Unable to load cameras.')
    } finally {
      setLoading(false)
    }
  }, [token])

  const refreshStatus = useCallback(
    async (cameraList: Camera[]) => {
      if (!token) return

      const updated = await Promise.all(
        cameraList.map(async (camera) => {
          try {
            const status = await getCameraStatus(
              token,
              camera.id,
            )

            return {
              ...camera,
              ...status,
            }
          } catch {
            return camera
          }
        }),
      )

      setCameras((current) =>
        current.map((camera) => {
          const fresh = updated.find(
            (item) => item.id === camera.id,
          )

          return fresh || camera
        }),
      )
    },
    [token],
  )

  const requestLiveToken = useCallback(
    async (cameraId: number) => {
      if (!token) return false

      try {
        const result = await getCameraLiveToken(
          token,
          cameraId,
        )

        setLiveTokens((current) => ({
          ...current,
          [cameraId]: result.token,
        }))

        setStreamErrors((current) => ({
          ...current,
          [cameraId]: false,
        }))

        setStreamVersion((current) => ({
          ...current,
          [cameraId]: (current[cameraId] || 0) + 1,
        }))

        return true
      } catch (err: any) {
        console.error(
          `LIVE TOKEN ERROR [${cameraId}]:`,
          err,
        )

        setLiveTokens((current) => {
          const next = { ...current }
          delete next[cameraId]
          return next
        })

        setStreamErrors((current) => ({
          ...current,
          [cameraId]: true,
        }))

        return false
      }
    },
    [token],
  )

  useEffect(() => {
    loadCameras()
  }, [loadCameras])

  useEffect(() => {
    if (!cameras.length) return

    refreshStatus(cameras)

    const interval = window.setInterval(() => {
      refreshStatus(cameras)
    }, 5000)

    return () => window.clearInterval(interval)
  }, [cameras, refreshStatus])

  useEffect(() => {
    cameras.forEach((camera) => {
      const supportsOnvif =
        camera.connection_type === 'ONVIF' ||
        camera.onvif_supported === true ||
        camera.ptz_supported === true

      if (camera.host && supportsOnvif) {
        void checkCameraPTZ(camera.id)
      }
    })
  }, [cameras, checkCameraPTZ])

  useEffect(() => {
    if (!token) return

    cameras.forEach((camera) => {
      const running =
        camera.running === true &&
        camera.status === 'ONLINE'

      if (
        running &&
        !liveTokens[camera.id] &&
        !streamErrors[camera.id]
      ) {
        void requestLiveToken(camera.id)
      }

      if (!running && liveTokens[camera.id]) {
        setLiveTokens((current) => {
          const next = { ...current }
          delete next[camera.id]
          return next
        })
      }
    })
  }, [
    cameras,
    token,
    liveTokens,
    streamErrors,
    requestLiveToken,
  ])

  useEffect(() => {
    const onFullscreenChange = () => {
      const element = document.fullscreenElement

      if (!element) {
        setFullscreenId(null)
        return
      }

      const cameraId = Number(
        (element as HTMLElement).dataset.cameraId,
      )

      setFullscreenId(
        Number.isFinite(cameraId) ? cameraId : null,
      )
    }

    document.addEventListener(
      'fullscreenchange',
      onFullscreenChange,
    )

    return () => {
      document.removeEventListener(
        'fullscreenchange',
        onFullscreenChange,
      )
    }
  }, [])

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (
        event.key === 'Escape' &&
        document.fullscreenElement === null
      ) {
        setFullscreenId(null)
      }
    }

    document.addEventListener('keydown', onKeyDown)
    return () => {
      document.removeEventListener('keydown', onKeyDown)
    }
  }, [])

  const handleStart = async (cameraId: number) => {
    setActionId(cameraId)
    setMessage('')
    setError('')

    try {
      setStreamErrors((current) => ({
        ...current,
        [cameraId]: false,
      }))

      const response = await startCamera(
        token,
        cameraId,
      )

      setMessage(
        `Camera ${cameraId}: ${
          response?.status || 'started'
        }`,
      )

      await loadCameras()
      await requestLiveToken(cameraId)
    } catch (err: any) {
      console.error('START ERROR:', err)

      setError(
        err?.response?.data?.detail ||
          `Unable to start camera ${cameraId}.`,
      )
    } finally {
      setActionId(null)
    }
  }

  const handleStop = async (cameraId: number) => {
    setActionId(cameraId)
    setMessage('')
    setError('')

    try {
      const response = await stopCamera(
        token,
        cameraId,
      )

      setMessage(
        `Camera ${cameraId}: ${
          response?.status || 'stopping'
        }`,
      )

      setLiveTokens((current) => {
        const next = { ...current }
        delete next[cameraId]
        return next
      })

      setStreamErrors((current) => ({
        ...current,
        [cameraId]: false,
      }))

      if (
        document.fullscreenElement ===
        previewRefs.current[cameraId]
      ) {
        await document.exitFullscreen().catch(() => {})
      }

      await loadCameras()
    } catch (err: any) {
      console.error('STOP ERROR:', err)

      setError(
        err?.response?.data?.detail ||
          `Unable to stop camera ${cameraId}.`,
      )
    } finally {
      setActionId(null)
    }
  }

  const handlePreviewWheel = (
    event: React.WheelEvent,
    cameraId: number,
  ) => {
    event.preventDefault()

    const view =
      digitalView[cameraId] ||
      DEFAULT_DIGITAL_VIEW

    const delta =
      event.deltaY < 0
        ? 0.15
        : -0.15

    const zoom = clamp(
      view.zoom + delta,
      1,
      4,
    )

    setCameraDigitalView(
      cameraId,
      {
        zoom,
        panX:
          zoom === 1
            ? 0
            : view.panX,
        panY:
          zoom === 1
            ? 0
            : view.panY,
      },
    )
  }

  const handlePreviewPointerDown = (
    event: React.PointerEvent,
    cameraId: number,
  ) => {
    const view =
      digitalView[cameraId] ||
      DEFAULT_DIGITAL_VIEW

    if (view.zoom <= 1) {
      return
    }

    ;(
      event.currentTarget as HTMLElement
    ).setPointerCapture(event.pointerId)

    dragRefs.current[cameraId] = {
      startX: event.clientX,
      startY: event.clientY,
      panX: view.panX,
      panY: view.panY,
    }
  }

  const handlePreviewPointerMove = (
    event: React.PointerEvent,
    cameraId: number,
  ) => {
    const drag =
      dragRefs.current[cameraId]

    if (!drag) {
      return
    }

    const element =
      previewRefs.current[cameraId]

    if (!element) {
      return
    }

    const rect =
      element.getBoundingClientRect()

    const sensitivity =
      Math.max(
        0.35,
        (digitalView[cameraId]?.zoom || 1) *
          0.6,
      )

    const dx =
      ((event.clientX - drag.startX) /
        Math.max(rect.width, 1)) *
      100 *
      sensitivity

    const dy =
      ((event.clientY - drag.startY) /
        Math.max(rect.height, 1)) *
      100 *
      sensitivity

    setCameraDigitalView(
      cameraId,
      {
        panX: clamp(
          drag.panX + dx,
          -35,
          35,
        ),
        panY: clamp(
          drag.panY + dy,
          -35,
          35,
        ),
      },
    )
  }

  const handlePreviewPointerUp = (
    event: React.PointerEvent,
    cameraId: number,
  ) => {
    delete dragRefs.current[cameraId]

    try {
      ;(
        event.currentTarget as HTMLElement
      ).releasePointerCapture(event.pointerId)
    } catch {
      // Pointer may already have been released.
    }
  }

  const handlePreviewDoubleClick = (
    event: React.MouseEvent,
    cameraId: number,
  ) => {
    event.preventDefault()
    resetDigitalView(cameraId)
  }

  const handleFullscreen = async (
    cameraId: number,
  ) => {
    const element = previewRefs.current[cameraId]

    if (!element) return

    if (fullscreenId === cameraId) {
      if (document.fullscreenElement === element) {
        await document.exitFullscreen()
      } else {
        setFullscreenId(null)
      }
      return
    }

    setFullscreenId(cameraId)

    try {
      if (document.fullscreenEnabled && element.requestFullscreen) {
        await element.requestFullscreen()
      }
    } catch {
      // The fixed-position viewer remains available when native fullscreen is blocked.
    }
  }

  const handleReconnect = async (
    cameraId: number,
  ) => {
    setMessage('')
    setError('')

    setStreamErrors((current) => ({
      ...current,
      [cameraId]: false,
    }))

    const success =
      await requestLiveToken(cameraId)

    if (!success) {
      setError(
        `Unable to reconnect Camera ${cameraId}.`,
      )
    }
  }

  const openAddForm = () => {
    setEditingCamera(null)
    setForm(emptyCameraForm)
    setShowCameraForm(true)
    setDiscoveryDevices([])
    setDiscoveryMessage('')
    setFormTestResult('')
    setMessage('')
    setError('')
  }

  const openEditForm = (camera: Camera) => {
    setEditingCamera(camera)
    setForm({
      name: camera.name || '',
      main_stream_url: getMainStreamUrl(camera),
      username: camera.username || '',
      password: '',
      connection_type: camera.connection_type || 'RTSP',
      host: camera.host || '',
      port: camera.port ?? 80,
      manufacturer: camera.manufacturer || '',
      model: camera.model || '',
      onvif_supported: camera.onvif_supported === true,
      description: camera.description || '',
      location: camera.location || '',
      enabled: camera.enabled !== false,
      recording_enabled: camera.recording_enabled !== false,
      ai_supported: camera.ai_supported === true,
      rtsp_supported: true,
    })
    setShowCameraForm(true)
    setMessage('')
    setError('')
  }

  const runCameraDiscovery = async (
    type: 'network' | 'onvif' | 'local',
  ) => {
    setDiscoveryBusy(type)
    setDiscoveryMessage(
      type === 'network'
        ? 'Searching this local network for ONVIF and RTSP cameras...'
        : type === 'onvif'
        ? 'Searching the local network for ONVIF cameras...'
        : 'Checking local camera devices...',
    )
    setError('')

    try {
      const result =
        type === 'network'
          ? await discoverNetworkCameras(token)
          : type === 'onvif'
            ? await discoverOnvifCameras(token)
            : await discoverLocalCameras(token)
      setDiscoveryDevices((current) => [
        ...current.filter(
          (device) => {
            const replacing =
              type === 'local'
                ? device.connection_type === 'LOCAL'
                : type === 'onvif'
                  ? device.connection_type === 'ONVIF'
                  : ['ONVIF', 'RTSP'].includes(device.connection_type)
            return !replacing
          },
        ),
        ...result.devices,
      ])
      setDiscoveryMessage(
        type === 'network'
          ? `${result.detail} Networks: ${result.networks_scanned?.join(', ') || 'none found'}.`
          : result.detail,
      )
    } catch (err: any) {
      setDiscoveryMessage(
        err?.response?.data?.detail ||
          'Camera discovery failed. Check the network and try again.',
      )
    } finally {
      setDiscoveryBusy(null)
    }
  }

  const selectDiscoveredCamera = (
    device: CameraDiscoveryResult,
  ) => {
    setEditingCamera(null)
    setForm((current) => ({
      ...current,
      name: device.name,
      connection_type: device.connection_type,
      host: device.host,
      port: device.port,
      manufacturer: device.manufacturer,
      model: device.model,
      onvif_supported: device.connection_type === 'ONVIF',
      main_stream_url: device.stream_url || '',
    }))
    setShowCameraForm(true)
    setFormTestResult('')
    setDiscoveryMessage(
      device.connection_type === 'LOCAL'
        ? `${device.name} selected. Test the device, then save.`
        : `${device.name} selected. Enter credentials if required, find/test the video, then save.`,
    )
  }

  const handleResolveOnvifStream = async () => {
    if (!form.host || !form.username || !form.password) {
      setFormTestResult(
        'Enter the camera IP, username, and password first.',
      )
      return
    }

    setFormTestResult('Requesting a stream URI from the camera...')
    setError('')
    try {
      const result = await resolveOnvifStream(token, {
        host: form.host,
        port: form.port || 80,
        username: form.username,
        password: form.password,
      })
      setForm((current) => ({
        ...current,
        main_stream_url: result.stream_url,
      }))
      setFormTestResult(
        'Stream URI received. Test the connection before saving.',
      )
    } catch (err: any) {
      setFormTestResult(
        err?.response?.data?.detail ||
          'Unable to retrieve a stream URI. Check ONVIF settings and credentials.',
      )
    }
  }

  const handleFindRtspStream = async () => {
    if (!form.host) {
      setFormTestResult('Select a discovered RTSP camera first.')
      return
    }

    setTestingFormConnection(true)
    setFormTestResult('Trying common camera stream paths...')
    setError('')
    try {
      const result = await findRtspStream(token, {
        host: form.host,
        port: form.connection_type === 'ONVIF' ? 554 : form.port || 554,
        username: form.username,
        password: form.password,
      })
      setForm((current) => ({
        ...current,
        main_stream_url: result.stream_url,
      }))
      setFormTestResult(
        `Working video found: ${result.width}x${result.height}. Test it, then save.`,
      )
    } catch (err: any) {
      setFormTestResult(
        err?.response?.data?.detail ||
          'No common stream path worked. Enter the RTSP path from the camera label or vendor settings.',
      )
    } finally {
      setTestingFormConnection(false)
    }
  }

  const handleTestFormConnection = async () => {
    setTestingFormConnection(true)
    setFormTestResult('Testing camera stream and reading a frame...')
    setError('')

    try {
      const result = await testCameraStream(token, {
        stream_url: form.main_stream_url.trim(),
        connection_type: form.connection_type,
        username: form.username.trim(),
        password: form.password,
      })
      setFormTestResult(
        result.status === 'connected'
          ? `Connected: ${result.width}x${result.height} at ${result.fps} FPS.`
          : `${result.status}: ${result.detail}`,
      )
    } catch (err: any) {
      setFormTestResult(
        err?.response?.data?.detail ||
          'Camera connection test failed.',
      )
    } finally {
      setTestingFormConnection(false)
    }
  }

  const validateForm = () => {
    if (!form.name.trim()) {
      return 'Camera name is required.'
    }

    if (!form.main_stream_url.trim()) {
      return form.connection_type === 'LOCAL'
        ? 'Select a local camera by scanning local devices.'
        : 'RTSP/stream URL is required.'
    }

    if (form.connection_type === 'LOCAL') {
      if (!/^local:\/\/\d{1,2}$/i.test(form.main_stream_url.trim())) {
        return 'Select a valid local camera from the discovery results.'
      }
    } else if (
      !/^((rtsp|rtsps|http|https):\/\/).+/i.test(
        form.main_stream_url.trim(),
      )
    ) {
      return 'Stream URL must start with rtsp://, rtsps://, http://, or https://.'
    }

    return ''
  }

  const cameraPayload = () => {
    const streamUrl = form.main_stream_url.trim()
    const payload: CameraPayload = {
      name: form.name.trim(),
      main_stream_url: streamUrl,
      username: form.username.trim(),
      connection_type: form.connection_type,
      host: form.host.trim(),
      port: form.port,
      manufacturer: form.manufacturer.trim(),
      model: form.model.trim(),
      onvif_supported: form.onvif_supported,
      description: form.description.trim(),
      location: form.location.trim(),
      enabled: form.enabled,
      recording_enabled: form.recording_enabled,
      ai_supported: form.ai_supported,
      rtsp_supported:
        form.connection_type === 'RTSP' ||
        streamUrl.toLowerCase().startsWith('rtsp://') ||
        streamUrl.toLowerCase().startsWith('rtsps://'),
    }

    if (form.password) {
      payload.credential_encrypted = form.password
    }

    return payload
  }

  const saveCamera = async (event: FormEvent) => {
    event.preventDefault()

    const validationError = validateForm()

    if (validationError) {
      setError(validationError)
      return
    }

    setSavingCamera(true)
    setMessage('')
    setError('')

    try {
      const saved = editingCamera
        ? await updateCamera(
            token,
            editingCamera.id,
            cameraPayload(),
          )
        : await createCamera(token, cameraPayload())

      setMessage(
        `${saved.name || 'Camera'} ${
          editingCamera ? 'updated' : 'added'
        } successfully.`,
      )
      setShowCameraForm(false)
      setEditingCamera(null)
      setForm(emptyCameraForm)
      await loadCameras()
    } catch (err: any) {
      const data = err?.response?.data
      setError(
        data?.detail ||
          data?.name?.[0] ||
          data?.main_stream_url?.[0] ||
          data?.organization?.[0] ||
          'Unable to save camera.',
      )
    } finally {
      setSavingCamera(false)
    }
  }

  const handleTestConnection = async (
    camera: Camera,
    streamUrl?: string,
  ) => {
    setTestingId(camera.id)
    setError('')
    setTestResults((current) => ({
      ...current,
      [camera.id]: 'Testing...',
    }))

    try {
      const result = await testCameraConnection(
        token,
        camera.id,
        streamUrl,
      )

      setTestResults((current) => ({
        ...current,
        [camera.id]: `${result.status}: ${result.detail}`,
      }))

      await refreshStatus([camera])
    } catch (err: any) {
      setTestResults((current) => ({
        ...current,
        [camera.id]:
          err?.response?.data?.detail ||
          'Connection test failed.',
      }))
    } finally {
      setTestingId(null)
    }
  }

  const handleDeleteCamera = async (camera: Camera) => {
    if (
      !window.confirm(
        `Remove "${camera.name}"? Existing recordings and events will remain in history.`,
      )
    ) {
      return
    }

    setActionId(camera.id)
    setMessage('')
    setError('')

    try {
      if (camera.running) {
        await stopCamera(token, camera.id)
      }

      await deleteCamera(token, camera.id)
      setMessage(`${camera.name} removed. Recordings were not deleted.`)
      await loadCameras()
    } catch (err: any) {
      setError(
        err?.response?.data?.detail ||
          'Unable to delete camera.',
      )
    } finally {
      setActionId(null)
    }
  }

  const online = cameras.filter(
    (camera) => camera.status === 'ONLINE',
  ).length

  const running = cameras.filter(
    (camera) => camera.running === true,
  ).length

  const recording = cameras.filter(
    (camera) => camera.recording === true,
  ).length

  const getLiveUrl = (
    cameraId: number,
    liveToken: string,
  ) => {
    const version = streamVersion[cameraId] || 0
    const backendOrigin = getApiOrigin()

    return `${backendOrigin}/api/cameras/${cameraId}/live/?access_token=${encodeURIComponent(
      liveToken,
    )}&ai_overlay=1&v=${version}`
  }

  return (
    <div className="cameras-page">
      <div className="camera-page-header">
        <div>
          <h2>Camera Monitoring</h2>
          <p>
            Live camera status and monitoring controls.
          </p>
        </div>

        <div className="camera-header-actions">
          <button
            className="camera-auto-search-button"
            onClick={() => runCameraDiscovery('network')}
            disabled={discoveryBusy !== null}
          >
            {discoveryBusy === 'network'
              ? 'Searching cameras...'
              : 'Auto Search Cameras'}
          </button>

          <button
            className="camera-refresh-button"
            onClick={() => runCameraDiscovery('local')}
            disabled={discoveryBusy !== null}
          >
            {discoveryBusy === 'local'
              ? 'Scanning devices...'
              : 'Scan USB Camera'}
          </button>

          <button
            className="camera-refresh-button"
            onClick={loadCameras}
            disabled={loading}
          >
            Refresh
          </button>

          <button
            className="camera-add-button"
            onClick={openAddForm}
          >
            + Add Camera
          </button>
        </div>
      </div>

      <section className="camera-discovery-panel">
        <div className="camera-discovery-heading">
          <h3>Find and Connect Cameras</h3>
          <p>
            Use <strong>Auto Search Cameras</strong> to look for ONVIF and
            RTSP devices on this local network, or <strong>Scan USB
            Camera</strong> for devices attached to this computer. Select a
            result to test its video and add it.
          </p>
        </div>

        {discoveryMessage && (
          <div className="camera-discovery-message">
            {discoveryMessage}
          </div>
        )}
        {discoveryDevices.length > 0 && (
          <div className="camera-discovery-results">
            {discoveryDevices.map((device) => (
              <article
                className="camera-discovery-result"
                key={device.id}
              >
                <div>
                  <strong>{device.name}</strong>
                  <span>
                    {device.host
                      ? `${device.host}:${device.port}`
                      : device.stream_url}
                  </span>
                  <small>
                    {[device.manufacturer, device.model]
                      .filter(Boolean)
                      .join(' · ') || device.protocol}
                    {' · '}
                    {device.status}
                  </small>
                </div>
                <button
                  type="button"
                  onClick={() => selectDiscoveredCamera(device)}
                >
                  Connect / Add
                </button>
              </article>
            ))}
          </div>
        )}
      </section>

      {showCameraForm && (
        <form className="camera-form" onSubmit={saveCamera}>
          <div className="camera-form-header">
            <div>
              <h3>
                {editingCamera ? 'Edit Camera' : 'Add Camera'}
              </h3>
              <p>
                Add IP cameras, ONVIF devices, DVR/NVR systems, local USB cameras,
                or compatible network streams.
              </p>
            </div>

            <button
              type="button"
              onClick={() => setShowCameraForm(false)}
            >
              Close
            </button>
          </div>

          <div className="camera-form-grid">
            <label>
              Camera name
              <input
                value={form.name}
                onChange={(event) =>
                  setForm({ ...form, name: event.target.value })
                }
                required
              />
            </label>

            <label>
              Camera type
              <select
                value={form.connection_type}
                onChange={(event) =>
                  setForm({
                    ...form,
                    connection_type: event.target.value,
                    port:
                      event.target.value === 'RTSP'
                        ? 554
                        : event.target.value === 'ONVIF'
                          ? 80
                          : form.port,
                  })
                }
              >
                <option value="RTSP">IP camera (RTSP / RTSPS)</option>
                <option value="ONVIF">ONVIF camera</option>
                <option value="NVR">DVR / NVR system</option>
                <option value="LOCAL">Local USB / built-in camera</option>
                <option value="OTHER">Other network stream (RTSP / HTTP / HTTPS)</option>
              </select>
            </label>

            <p className="camera-form-hint wide">
              {form.connection_type === 'LOCAL'
                ? 'Select a camera attached to this PC using Scan Local Devices.'
                : form.connection_type === 'ONVIF'
                  ? 'Enter the ONVIF device address and credentials, resolve its video stream, then test it before saving.'
                  : form.connection_type === 'NVR'
                    ? 'Use the NVR/DVR video stream URL. For multi-channel systems, include the channel in the stream path.'
                    : form.connection_type === 'OTHER'
                      ? 'Supported stream URL schemes: rtsp://, rtsps://, http://, and https://.'
                      : 'Enter an RTSP/RTSPS video URL. You can scan the network or use Find Working Stream to test common paths.'}
            </p>

            <label>
              Camera / recorder IP or host
              <input
                value={form.host}
                onChange={(event) =>
                  setForm({ ...form, host: event.target.value })
                }
                placeholder="192.168.1.50"
              />
            </label>

            <label>
              Connection port (optional)
              <input
                type="number"
                min={1}
                max={65535}
                value={form.port ?? ''}
                onChange={(event) =>
                  setForm({
                    ...form,
                    port: event.target.value
                      ? Number(event.target.value)
                      : null,
                  })
                }
              />
            </label>

            <label className="wide">
              {form.connection_type === 'LOCAL'
                ? 'Local device source'
                : 'RTSP/stream URL'}
              <input
                value={form.main_stream_url}
                onChange={(event) =>
                  setForm({
                    ...form,
                    main_stream_url: event.target.value,
                  })
                }
                placeholder={
                  form.connection_type === 'LOCAL'
                    ? 'Select a local device above'
                    : form.connection_type === 'OTHER'
                      ? 'rtsp://, rtsps://, http://, or https:// stream URL'
                      : form.connection_type === 'NVR'
                        ? 'rtsp://recorder-host:554/channel-path'
                        : 'rtsp://camera-host:554/stream'
                }
                required
              />
            </label>

            <label>
              Username
              <input
                value={form.username}
                onChange={(event) =>
                  setForm({
                    ...form,
                    username: event.target.value,
                  })
                }
                autoComplete="off"
              />
            </label>

            <label>
              Password
              <input
                value={form.password}
                onChange={(event) =>
                  setForm({
                    ...form,
                    password: event.target.value,
                  })
                }
                placeholder={
                  editingCamera
                    ? 'Leave blank to keep saved password'
                    : ''
                }
                type="password"
                autoComplete="new-password"
              />
            </label>

            <label>
              Location
              <input
                value={form.location}
                onChange={(event) =>
                  setForm({
                    ...form,
                    location: event.target.value,
                  })
                }
              />
            </label>

            <label className="wide">
              Description
              <textarea
                value={form.description}
                onChange={(event) =>
                  setForm({
                    ...form,
                    description: event.target.value,
                  })
                }
                rows={3}
              />
            </label>
          </div>

          <div className="camera-form-toggles">
            <label>
              <input
                checked={form.enabled}
                type="checkbox"
                onChange={(event) =>
                  setForm({
                    ...form,
                    enabled: event.target.checked,
                  })
                }
              />
              Enabled
            </label>

            <label>
              <input
                checked={form.recording_enabled}
                type="checkbox"
                onChange={(event) =>
                  setForm({
                    ...form,
                    recording_enabled: event.target.checked,
                  })
                }
              />
              Recording
            </label>

            <label>
              <input
                checked={form.ai_supported}
                type="checkbox"
                onChange={(event) =>
                  setForm({
                    ...form,
                    ai_supported: event.target.checked,
                  })
                }
              />
              AI processing
            </label>
          </div>

          <div className="camera-form-actions">
            {form.connection_type === 'ONVIF' && (
              <button
                disabled={testingFormConnection}
                onClick={handleResolveOnvifStream}
                type="button"
              >
                Resolve Stream URI
              </button>
            )}
            {form.connection_type !== 'LOCAL' && form.host && (
              <button
                disabled={testingFormConnection}
                onClick={handleFindRtspStream}
                type="button"
              >
                {testingFormConnection
                  ? 'Finding stream...'
                  : 'Find Working Stream'}
              </button>
            )}
            <button
              disabled={
                testingFormConnection ||
                !form.main_stream_url.trim()
              }
              onClick={handleTestFormConnection}
              type="button"
            >
              {testingFormConnection
                ? 'Testing...'
                : 'Test Connection'}
            </button>
            <button disabled={savingCamera} type="submit">
              {savingCamera ? 'Saving...' : 'Save Camera'}
            </button>
          </div>
          {formTestResult && (
            <div className="camera-form-test-result">
              {formTestResult}
            </div>
          )}
        </form>
      )}

      <div className="camera-summary">
        <div>
          <span>Total Cameras</span>
          <strong>{cameras.length}</strong>
        </div>

        <div>
          <span>Online</span>
          <strong className="summary-online">
            {online}
          </strong>
        </div>

        <div>
          <span>Running</span>
          <strong>{running}</strong>
        </div>

        <div>
          <span>Recording</span>
          <strong className="summary-recording">
            {recording}
          </strong>
        </div>
      </div>

      {message && (
        <div className="camera-alert success">
          {message}
        </div>
      )}

      {error && (
        <div className="camera-alert error">
          {error}
        </div>
      )}

      {loading ? (
        <div className="camera-empty">
          Loading cameras...
        </div>
      ) : cameras.length === 0 ? (
        <div className="camera-empty">
          <div className="camera-empty-icon">
            CAM
          </div>

          <h3>No cameras found</h3>

          <p>
            Add a camera to start live monitoring.
          </p>
        </div>
      ) : (
        <div className="camera-grid-new">
          {cameras.map((camera) => {
            const isOnline =
              camera.status === 'ONLINE'

            const isRunning =
              camera.running === true

            const busy = actionId === camera.id

            const streamFailed =
              streamErrors[camera.id] === true

            const liveToken =
              liveTokens[camera.id]

            const showLive =
              isOnline &&
              isRunning &&
              Boolean(liveToken) &&
              !streamFailed

            const view =
              digitalView[camera.id] ||
              DEFAULT_DIGITAL_VIEW

            const cameraPTZ =
              ptzStatus[camera.id]

            const hasPhysicalPTZ =
              cameraPTZ?.ptz_supported === true

            const cameraPTZBusy =
              ptzBusy[camera.id] === true

            return (
              <article
                className="camera-card-new"
                key={camera.id}
              >
                <div
                  ref={(element) => {
                    previewRefs.current[camera.id] =
                      element
                  }}
                  data-camera-id={camera.id}
                  className={`camera-preview-new ${
                    fullscreenId === camera.id
                      ? 'is-fullscreen'
                      : ''
                  }`}
                  onWheel={(event) =>
                    handlePreviewWheel(
                      event,
                      camera.id,
                    )
                  }
                  onPointerDown={(event) =>
                    handlePreviewPointerDown(
                      event,
                      camera.id,
                    )
                  }
                  onPointerMove={(event) =>
                    handlePreviewPointerMove(
                      event,
                      camera.id,
                    )
                  }
                  onPointerUp={(event) =>
                    handlePreviewPointerUp(
                      event,
                      camera.id,
                    )
                  }
                  onPointerCancel={(event) =>
                    handlePreviewPointerUp(
                      event,
                      camera.id,
                    )
                  }
                  onDoubleClick={(event) =>
                    handlePreviewDoubleClick(
                      event,
                      camera.id,
                    )
                  }
                >
                  {showLive ? (
                    <img
                      key={`${camera.id}-${streamVersion[camera.id] || 0}`}
                      src={getLiveUrl(
                        camera.id,
                        liveToken,
                      )}
                      alt={`${camera.name || 'Camera'} live stream`}
                      className="camera-live-image"
                      style={{
                        transform:
                          `translate(${view.panX}%, ${view.panY}%) ` +
                          `scale(${view.zoom})`,
                        transformOrigin: 'center center',
                      }}
                      onError={() => {
                        setStreamErrors((current) => ({
                          ...current,
                          [camera.id]: true,
                        }))
                      }}
                    />
                  ) : (
                    <div className="camera-no-live">
                      <div className="camera-preview-icon">
                        CAM
                      </div>

                      <span>
                        {streamFailed
                          ? 'LIVE STREAM ERROR'
                          : isOnline
                            ? isRunning
                              ? 'CONNECTING LIVE STREAM'
                              : 'CAMERA ONLINE'
                            : 'NO LIVE STREAM'}
                      </span>
                    </div>
                  )}

                  <div className="camera-view-toolbar">
                    <button
                      type="button"
                      aria-label="Retry camera live stream"
                      title="Reconnect live stream"
                      onClick={() =>
                        handleReconnect(
                          camera.id,
                        )
                      }
                    >
                      RETRY
                    </button>

                    <button
                      type="button"
                      aria-label={
                        fullscreenId === camera.id
                          ? 'Exit fullscreen'
                          : 'Enter fullscreen'
                      }
                      title={
                        fullscreenId === camera.id
                          ? 'Exit fullscreen (or press Esc)'
                          : 'Fullscreen'
                      }
                      onClick={() =>
                        handleFullscreen(
                          camera.id,
                        )
                      }
                    >
                      {fullscreenId === camera.id ? 'EXIT' : 'FULL'}
                    </button>
                  </div>

                  <div className="camera-digital-controls">
                    <div className="camera-control-group camera-viewpoint-group">
                      <strong>AKS VisionX · VIEW POINT</strong>

                      <div className="camera-viewpoint-controls">
                        {hasPhysicalPTZ ? (
                          <div className="camera-physical-controls">
                            <div
                              className="camera-pan-tilt-pad"
                              role="group"
                              aria-label={`${camera.name} physical pan and tilt`}
                            >
                              <button
                                type="button"
                                className="pan-tilt-up"
                                aria-label="Tilt camera up"
                                title="Tilt up"
                                disabled={cameraPTZBusy}
                                onClick={() =>
                                  void ptzMove(
                                    camera.id,
                                    0,
                                    0.7,
                                    0,
                                  )
                                }
                              >
                                ▲
                              </button>
                              <button
                                type="button"
                                className="pan-tilt-left"
                                aria-label="Pan camera left"
                                title="Pan left"
                                disabled={cameraPTZBusy}
                                onClick={() =>
                                  void ptzMove(
                                    camera.id,
                                    -0.7,
                                    0,
                                    0,
                                  )
                                }
                              >
                                ◀
                              </button>
                              <button
                                type="button"
                                className="pan-tilt-stop"
                                aria-label="Stop camera movement"
                                title="Stop"
                                onClick={() =>
                                  void ptzStop(camera.id)
                                }
                              >
                                ●
                              </button>
                              <button
                                type="button"
                                className="pan-tilt-right"
                                aria-label="Pan camera right"
                                title="Pan right"
                                disabled={cameraPTZBusy}
                                onClick={() =>
                                  void ptzMove(
                                    camera.id,
                                    0.7,
                                    0,
                                    0,
                                  )
                                }
                              >
                                ▶
                              </button>
                              <button
                                type="button"
                                className="pan-tilt-down"
                                aria-label="Tilt camera down"
                                title="Tilt down"
                                disabled={cameraPTZBusy}
                                onClick={() =>
                                  void ptzMove(
                                    camera.id,
                                    0,
                                    -0.7,
                                    0,
                                  )
                                }
                              >
                                ▼
                              </button>
                            </div>
                            <div className="camera-physical-zoom">
                              <button
                                type="button"
                                aria-label="Zoom camera out"
                                title="Optical zoom out"
                                disabled={cameraPTZBusy}
                                onClick={() =>
                                  void ptzMove(
                                    camera.id,
                                    0,
                                    0,
                                    -0.7,
                                  )
                                }
                              >
                                ZOOM −
                              </button>
                              <button
                                type="button"
                                aria-label="Move camera to home position"
                                title="Go to home position"
                                onClick={() =>
                                  void ptzHome(camera.id)
                                }
                              >
                                HOME
                              </button>
                              <button
                                type="button"
                                aria-label="Zoom camera in"
                                title="Optical zoom in"
                                disabled={cameraPTZBusy}
                                onClick={() =>
                                  void ptzMove(
                                    camera.id,
                                    0,
                                    0,
                                    0.7,
                                  )
                                }
                              >
                                ZOOM +
                              </button>
                              {(ptzPresets[camera.id] || []).length > 0 && (
                                <select
                                  aria-label="Camera PTZ preset"
                                  defaultValue=""
                                  onChange={(event) => {
                                    const value = event.target.value
                                    if (value) {
                                      void ptzPreset(camera.id, value)
                                      event.target.value = ''
                                    }
                                  }}
                                >
                                  <option value="">PRESET</option>
                                  {(ptzPresets[camera.id] || []).map((preset) => (
                                    <option key={preset.token} value={preset.token}>
                                      {preset.name || preset.token}
                                    </option>
                                  ))}
                                </select>
                              )}
                            </div>
                          </div>
                        ) : (
                          <div className="camera-ptz-unavailable">
                            <span>
                              {ptzChecking[camera.id]
                                ? 'Checking ONVIF PTZ...'
                                : cameraPTZ?.detail ||
                                  (camera.connection_type === 'ONVIF'
                                    ? 'PTZ not detected'
                                    : 'Enable ONVIF to check motorized PTZ')}
                            </span>
                            {(camera.connection_type === 'ONVIF' ||
                              camera.onvif_supported ||
                              camera.ptz_supported) && (
                              <button
                                type="button"
                                disabled={ptzChecking[camera.id]}
                                onClick={() =>
                                  void checkCameraPTZ(
                                    camera.id,
                                    true,
                                  )
                                }
                              >
                                {ptzChecking[camera.id]
                                  ? 'CHECKING...'
                                  : 'CHECK PTZ'}
                              </button>
                            )}
                          </div>
                        )}

                        <div className="camera-zoom-row">
                          <button
                            type="button"
                            aria-label="Zoom out digital view"
                            title="Digital zoom out"
                            onClick={() => zoomOut(camera.id)}
                          >
                            −
                          </button>
                          <span>
                            VIEW {Math.round(view.zoom * 100)}%
                          </span>
                          <button
                            type="button"
                            aria-label="Zoom in digital view"
                            title="Digital zoom in"
                            onClick={() => zoomIn(camera.id)}
                          >
                            +
                          </button>
                          <button
                            type="button"
                            aria-label="Reset digital view"
                            title="Reset zoom and view point"
                            onClick={() => resetDigitalView(camera.id)}
                            disabled={
                              view.zoom === 1 &&
                              view.panX === 0 &&
                              view.panY === 0
                            }
                          >
                            RESET VIEW
                          </button>
                        </div>
                      </div>
                    </div>
                  </div>

                  <div
                    className={`camera-status ${
                      isOnline
                        ? 'online'
                        : 'offline'
                    }`}
                  >
                    <span />
                    {camera.status || 'UNKNOWN'}
                  </div>
                </div>

                <div className="camera-card-body">
                  <div className="camera-name-row">
                    <div>
                      <h3>
                        {camera.name ||
                          `Camera ${camera.id}`}
                      </h3>

                      <small>
                        Camera ID: {camera.id}
                      </small>
                    </div>

                    <div className="camera-card-actions">
                      <span
                        className={`running-state ${
                          isRunning
                            ? 'running'
                            : 'stopped'
                        }`}
                      >
                        {isRunning
                          ? 'RUNNING'
                          : 'STOPPED'}
                      </span>
                      <button
                        type="button"
                        className="camera-fullscreen-button"
                        aria-label={
                          fullscreenId === camera.id
                            ? `Exit fullscreen for ${camera.name}`
                            : `Open ${camera.name} in fullscreen`
                        }
                        onClick={() =>
                          void handleFullscreen(camera.id)
                        }
                      >
                        {fullscreenId === camera.id
                          ? 'EXIT FULL SCREEN'
                          : 'FULL SCREEN'}
                      </button>
                    </div>
                  </div>

                  <div
                    className={`recording-state ${
                      camera.recording
                        ? 'recording'
                        : 'idle'
                    }`}
                  >
                    <span />
                    {camera.recording
                      ? `Recording${camera.recording_id ? ` #${camera.recording_id}` : ''}`
                      : isRunning
                        ? 'Waiting for storage/frame'
                        : 'Recording idle'}
                  </div>

                  {camera.ai_supported && (
                    <div
                      className={`camera-ai-health ${
                        camera.ai_overlay_available
                          ? 'healthy'
                          : 'unavailable'
                      }`}
                      role="status"
                    >
                      <strong>
                        {camera.ai_overlay_available
                          ? 'AI DETECTION ACTIVE'
                          : 'AI DETECTION NOT READY'}
                      </strong>
                      <span>
                        {camera.ai_error ||
                          (camera.ai_overlay_available
                            ? `${camera.ai_person_count || 0} people · ${camera.ai_vehicle_count || 0} vehicles`
                            : 'Waiting for first successful inference frame.')}
                      </span>
                    </div>
                  )}

                  <div className="camera-meta">
                    <div>
                      <span>Enabled</span>

                      <strong>
                        {camera.enabled
                          ? 'Yes'
                          : 'No'}
                      </strong>
                    </div>

                    <div>
                      <span>Last Seen</span>

                      <strong>
                        {camera.last_seen
                          ? new Date(
                              camera.last_seen,
                            ).toLocaleString()
                          : 'Never'}
                      </strong>
                    </div>

                    <div>
                      <span>Recording Since</span>

                      <strong>
                        {camera.recording_started_at
                          ? new Date(
                              camera.recording_started_at,
                            ).toLocaleString()
                          : 'Not active'}
                      </strong>
                    </div>

                    <div>
                      <span>Stream</span>

                      <strong>
                        {camera.width && camera.height
                          ? `${camera.width}x${camera.height}`
                          : 'Unknown'}
                        {camera.fps
                          ? ` @ ${Number(camera.fps).toFixed(1)} FPS`
                          : ''}
                      </strong>
                    </div>

                    <div>
                      <span>AI</span>

                      <strong>
                        {camera.ai_supported
                          ? 'Enabled'
                          : 'Disabled'}
                      </strong>
                    </div>
                  </div>

                  {testResults[camera.id] && (
                    <div className="camera-test-result">
                      {testResults[camera.id]}
                    </div>
                  )}

                  <div className="camera-controls">
                    <button
                      className="camera-start"
                      disabled={
                        isRunning || busy
                      }
                      onClick={() =>
                        handleStart(camera.id)
                      }
                    >
                      {busy
                        ? 'Working...'
                        : 'Start'}
                    </button>

                    <button
                      className="camera-stop"
                      disabled={
                        !isRunning || busy
                      }
                      onClick={() =>
                        handleStop(camera.id)
                      }
                    >
                      Stop
                    </button>

                    <button
                      className="camera-status-button"
                      onClick={() =>
                        refreshStatus([camera])
                      }
                    >
                      Status
                    </button>

                    <button
                      className="camera-status-button"
                      disabled={testingId === camera.id}
                      onClick={() =>
                        void handleTestConnection(camera)
                      }
                    >
                      {testingId === camera.id
                        ? 'Testing...'
                        : 'Test'}
                    </button>

                    <button
                      className="camera-status-button"
                      onClick={() => openEditForm(camera)}
                    >
                      Edit
                    </button>

                    <button
                      className="camera-delete"
                      disabled={busy}
                      onClick={() =>
                        void handleDeleteCamera(camera)
                      }
                    >
                      Delete
                    </button>
                  </div>
                </div>
              </article>
            )
          })}
        </div>
      )}
    </div>
  )
}

export default Cameras
