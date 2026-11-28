import { NextResponse } from 'next/server'
import type { RowDataPacket } from 'mysql2/promise'
import { requirePermission, safeErrorResponse } from '@/lib/admin-api'
import { getDatabasePool } from '@/lib/db'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

export async function GET(request: Request) {
  const authorization = await requirePermission(request, 'admin.users.read')
  if (authorization.response || !authorization.session) return authorization.response

  const url = new URL(request.url)
  const search = (url.searchParams.get('q') ?? '').trim().slice(0, 100)
  const status = url.searchParams.get('status')
  try {
    const [rows] = await getDatabasePool().execute<(RowDataPacket & {
      id: string
      name: string
      email: string
      createdAt: Date
      status: 'active' | 'suspended'
      roles: string | null
    })[]>(
      `SELECT users.id, users.name, users.email, users.createdAt,
        COALESCE(controls.status, 'active') AS status,
        GROUP_CONCAT(DISTINCT roles.name ORDER BY roles.name SEPARATOR ',') AS roles
       FROM \`user\` AS users
       LEFT JOIN admin_user_controls AS controls ON controls.user_id = users.id
       LEFT JOIN auth_user_roles AS user_roles ON user_roles.user_id = users.id
       LEFT JOIN roles ON roles.id = user_roles.role_id
       WHERE (? = '' OR users.email LIKE ? OR users.name LIKE ?)
         AND (? = '' OR COALESCE(controls.status, 'active') = ?)
       GROUP BY users.id, users.name, users.email, users.createdAt, controls.status
       ORDER BY users.createdAt DESC LIMIT 200`,
      [search, `%${search}%`, `%${search}%`, status === 'active' || status === 'suspended' ? status : '', status ?? ''],
    )
    return NextResponse.json({ data: rows }, { headers: { 'Cache-Control': 'no-store' } })
  } catch (error) {
    return safeErrorResponse(error)
  }
}
