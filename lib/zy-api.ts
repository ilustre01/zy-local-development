export type ZyModuleRecord = {
  slug: string
  name: string
  description: string | null
  is_enabled: number | boolean
}

export type ZyHealth = {
  status: 'ok'
  database: 'connected'
}

export type ZyModuleResponse = {
  data: ZyModuleRecord[]
}

export const zyApiBase = (process.env.NEXT_PUBLIC_ZY_API_URL ?? '').replace(/\/+$/, '')
export const zyApiConfigured = zyApiBase.length > 0

export async function fetchZyJson<T>(url: string): Promise<T> {
  const response = await fetch(url, {
    headers: { Accept: 'application/json' },
    cache: 'no-store',
  })
  const payload = await response.json().catch(() => null) as T | { error?: string } | null
  if (!response.ok) {
    const message = payload && typeof payload === 'object' && 'error' in payload && typeof payload.error === 'string'
      ? payload.error
      : `ZY LOCAL API request failed (${response.status})`
    throw new Error(message)
  }
  if (payload === null) {
    throw new Error('ZY LOCAL API returned an invalid JSON response.')
  }

  return payload as T
}
