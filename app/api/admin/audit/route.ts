import type { RowDataPacket } from '@/lib/db-types'
import { adminJson, requirePermission, safeErrorResponse } from '@/lib/admin-api'
import { getDatabasePool } from '@/lib/db'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

export async function GET(request: Request) {
  const authorization = await requirePermission(request, 'admin.audit.read')
  if (authorization.response || !authorization.session) return authorization.response

  const requestedLimit = Number(new URL(request.url).searchParams.get('limit') ?? 50)
  const limit = Number.isInteger(requestedLimit) ? Math.min(Math.max(requestedLimit, 1), 100) : 50
  try {
    const [rows] = await getDatabasePool().execute<(RowDataPacket & {
      id: number
      actor_user_id: string | null
      actor_email: string | null
      action: string
      entity_type: string | null
      entity_id: string | null
      result: string
      details: unknown
      created_at: Date
    })[]>(
      `SELECT id, actor_user_id, actor_email, action, entity_type, entity_id, result, details, created_at
       FROM admin_audit_logs ORDER BY created_at DESC, id DESC LIMIT ?`,
      [limit],
    )
    return adminJson({ data: rows })
  } catch (error) {
    return safeErrorResponse(error)
  }
}
