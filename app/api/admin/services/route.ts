import type { RowDataPacket } from 'mysql2/promise'
import { adminJson, requirePermission, safeErrorResponse } from '@/lib/admin-api'
import { getDatabasePool } from '@/lib/db'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

export async function GET(request: Request) {
  const authorization = await requirePermission(request, 'admin.services.read')
  if (authorization.response || !authorization.session) return authorization.response

  try {
    const [rows] = await getDatabasePool().execute<(RowDataPacket & {
      slug: string
      name: string
      service_type: string
      status: string
      last_checked_at: Date | null
      configured: number
    })[]>(
      `SELECT slug, name, service_type, status, last_checked_at,
        CASE WHEN local_url IS NULL OR local_url = '' THEN 0 ELSE 1 END AS configured
       FROM services ORDER BY name`,
    )
    return adminJson({ data: rows, actions: 'unavailable_without_local_service_agent' })
  } catch (error) {
    return safeErrorResponse(error)
  }
}
