import axios from 'axios'

const API_ORIGIN_KEY = 'aks_api_origin'

export function getSavedApiOrigin() {
  return (
    localStorage.getItem(API_ORIGIN_KEY)?.trim() ||
    import.meta.env.VITE_API_ORIGIN?.trim() ||
    ''
  ).replace(/\/+$/, '')
}

export function configureApiOrigin(value: string) {
  const origin = value.trim().replace(/\/+$/, '')

  if (!origin) {
    localStorage.removeItem(API_ORIGIN_KEY)
    axios.defaults.baseURL = import.meta.env.VITE_API_ORIGIN?.trim() || undefined
    return
  }

  let parsed: URL
  try {
    parsed = new URL(origin)
  } catch {
    throw new Error('Enter a valid server origin, such as https://camera.example.com.')
  }

  const localHttpHost = ['localhost', '127.0.0.1', '[::1]'].includes(parsed.hostname)
  if (
    parsed.username ||
    parsed.password ||
    parsed.pathname !== '/' ||
    parsed.search ||
    parsed.hash ||
    (parsed.protocol !== 'https:' && !(parsed.protocol === 'http:' && localHttpHost))
  ) {
    throw new Error('Use an HTTPS server origin without a path. HTTP is allowed only for localhost.')
  }

  localStorage.setItem(API_ORIGIN_KEY, parsed.origin)
  axios.defaults.baseURL = parsed.origin
}

export function getApiOrigin() {
  return getSavedApiOrigin() || window.location.origin
}

const initialApiOrigin = getSavedApiOrigin()
if (initialApiOrigin) {
  axios.defaults.baseURL = initialApiOrigin
}
