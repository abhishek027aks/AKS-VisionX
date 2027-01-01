export type Camera = {
  id: number
  name: string
  manufacturer?: string
  model?: string
  description?: string
  location?: string
  connection_type?: string
  host?: string
  port?: number | null
  username?: string
  onvif_supported?: boolean
  rtsp_supported?: boolean
  ptz_supported?: boolean
  ptz_capabilities?: {
    onvif: boolean
    ptz: boolean
    pan: boolean
    tilt: boolean
    zoom: boolean
    home: boolean
    presets: boolean
  }
  status?: string
  running?: boolean
  recording?: boolean
  recording_id?: number | null
  recording_started_at?: string | null
  recording_enabled?: boolean
  ai_supported?: boolean
  ai_overlay_available?: boolean
  ai_error?: string | null
  ai_updated_at?: string | null
  ai_person_count?: number
  ai_vehicle_count?: number
  ai_object_count?: number
  anpr_status?: string
  anpr_candidate_count?: number
  anpr_updated_at?: string | null
  anpr_error?: string | null
  enabled?: boolean
  last_seen?: string | null
  main_stream?: {
    id: number
    url: string
    fps?: number | string | null
    width?: number | null
    height?: number | null
  } | null
  fps?: number | string | null
  width?: number | null
  height?: number | null
}

export type CameraStatus = {
  status?: string
  running?: boolean
  ai_overlay_available?: boolean
  ai_error?: string | null
  ai_person_count?: number
  ai_vehicle_count?: number
  ai_object_count?: number
  ai_updated_at?: string | null
  recording?: boolean
  recording_id?: number | null
  recording_started_at?: string | null
  recording_enabled?: boolean
  ai_supported?: boolean
  anpr_status?: string
  anpr_candidate_count?: number
  anpr_updated_at?: string | null
  anpr_error?: string | null
  enabled?: boolean
  last_seen?: string | null
  fps?: number | string | null
  width?: number | null
  height?: number | null
}
