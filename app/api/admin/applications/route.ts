import type { RowDataPacket } from '@/lib/db-types'
import { adminJson, isPlainObject, requirePermission, requireSameOrigin, safeErrorResponse } from '@/lib/admin-api'
import { writeAdminAudit } from '@/lib/admin-audit'
import { getDatabasePool } from '@/lib/db'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

export async function GET(request: Request) {
  const authorization = await requirePermission(request, 'admin.applications.read')
  if (authorization.response || !authorization.session) return authorization.response

  try {
    const [rows] = await getDatabasePool().execute<(RowDataPacket & {
      id: number
      name: string
      app_type: string
      url: string | null
      status: string
      updated_at: Date
    })[]>(
      'SELECT id, name, app_type, url, status, updated_at FROM admin_applications ORDER BY name',
    )
    return adminJson({ data: rows })
  } catch (error) {
    return safeErrorResponse(error)
  }
}

export async function POST(request: Request) {
  const originError = requireSameOrigin(request)
  if (originError) return originError
  const authorization = await requirePermission(request, 'admin.applications.manage')
  if (authorization.response || !authorization.session) return authorization.response

  let body: unknown
  try {
    body = await request.json()
  } catch {
    return adminJson({ error: 'Solicitud inválida.' }, 400)
  }
  if (!isPlainObject(body) || typeof body.name !== 'string' || typeof body.appType !== 'string'
    || body.name.trim().length < 2 || body.name.length > 160
    || body.appType.trim().length < 2 || body.appType.length > 80
    || (body.url !== null && body.url !== undefined && typeof body.url !== 'string')) {
    return adminJson({ error: 'Los datos de la aplicación no son válidos.' }, 400)
  }
  const url = typeof body.url === 'string' ? body.url.trim() : null
  if (url && (url.length > 500 || !/^https?:\/\//i.test(url))) {
    return adminJson({ error: 'La URL debe usar HTTP o HTTPS.' }, 400)
  }

  const connection = await getDatabasePool().getConnection()
  try {
    await connection.beginTransaction()
    const [result] = await connection.execute(
      'INSERT INTO admin_applications (name, app_type, url) VALUES (?, ?, ?)',
      [body.name.trim(), body.appType.trim(), url],
    )
    const id = Number((result as { insertId: number }).insertId)
    await writeAdminAudit(connection, {
      actorId: authorization.session.user.id,
      actorEmail: authorization.session.user.email,
      action: 'application.created',
      entityType: 'application',
      entityId: String(id),
      details: { name: body.name.trim(), appType: body.appType.trim() },
    })
    await connection.commit()
    return adminJson({ data: { id, name: body.name.trim(), appType: body.appType.trim(), url, status: 'installed' } }, 201)
  } catch (error) {
    await connection.rollback().catch(() => undefined)
    return safeErrorResponse(error)
  } finally {
    connection.release()
  }
}
