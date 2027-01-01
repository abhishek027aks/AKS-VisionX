import axios from 'axios'

const API = '/api'

const auth = (token: string) => ({
  headers: {
    Authorization: `Bearer ${token}`,
  },
})

export async function getApiList(
  token: string,
  endpoint: string,
) {
  const response = await axios.get(
    `${API}/${endpoint}`,
    auth(token),
  )

  const data = response.data

  if (Array.isArray(data)) {
    return data
  }

  return Array.isArray(data?.results)
    ? data.results
    : []
}

export async function getApiItem(
  token: string,
  endpoint: string,
) {
  const response = await axios.get(
    `${API}/${endpoint}`,
    auth(token),
  )

  return response.data
}

export async function createApiItem<T>(
  token: string,
  endpoint: string,
  payload: T,
) {
  const response = await axios.post(
    `${API}/${endpoint}`,
    payload,
    auth(token),
  )

  return response.data
}

export async function updateApiItem<T>(
  token: string,
  endpoint: string,
  id: number,
  payload: T,
) {
  const response = await axios.patch(
    `${API}/${endpoint}${id}/`,
    payload,
    auth(token),
  )

  return response.data
}

export async function deleteApiItem(
  token: string,
  endpoint: string,
  id: number,
) {
  await axios.delete(
    `${API}/${endpoint}${id}/`,
    auth(token),
  )
}
