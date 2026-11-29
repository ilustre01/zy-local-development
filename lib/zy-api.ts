export type ZyModuleRecord = {
  slug: string
  name: string
  description: string | null
  is_enabled: number | boolean
}

export type ZyHealth = {
  status: 'ok' | 'error' | 'setup_required'
  database: string
  message: string
  configuredDatabase?: string
  databaseName?: string | null
  ownerConfigured?: boolean
  initialization?: string
  missingConfigKeys?: string[]
  checks?: {
    server: string
    database: string
    query: string
    tables: string
    migrations?: string
    initialization?: string
  }
  tableCount?: number
  tables?: string[]
  missingTables?: string[]
  missingColumns?: Record<string, string[]>
  missingIndexes?: Record<string, string[]>
  missingForeignKeys?: Record<string, string[]>
  migrations?: {
    status: string
    count: number | null
    applied: string[]
    pending: string[]
  }
  superAdminExists?: boolean | null
  checkedAt?: string
}

export type ZyModuleResponse = {
  data: ZyModuleRecord[]
}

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
