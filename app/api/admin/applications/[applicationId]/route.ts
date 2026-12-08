import type { RowDataPacket } from '@/lib/db-types'
import { adminJson, isPlainObject, requirePermission, requireSameOrigin, safeErrorResponse } from '@/lib/admin-api'
import { writeAdminAudit } from '@/lib/admin-audit'
import { getDatabasePool } from '@/lib/db'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

type RouteContext = { params: Promise<{ applicationId: string }> }

export async function PATCH(request: Request, context: RouteContext) {
  const originError = requireSameOrigin(request)
  if (originError) return originError
  const authorization = await requirePermission(request, 'admin.applications.manage')
  if (authorization.response || !authorization.session) return authorization.response

  const { applicationId } = await context.params
  const id = Number(applicationId)
  if (!Number.isSafeInteger(id) || id < 1) return adminJson({ error: 'Aplicación no válida.' }, 400)

  let body: unknown
  try {
    body = await request.json()
  } catch {
    return adminJson({ error: 'Solicitud inválida.' }, 400)
  }
  if (!isPlainObject(body) || !['installed', 'disabled', 'error'].includes(String(body.status))) {
    return adminJson({ error: 'Estado no válido.' }, 400)
  }
  const status = body.status as 'installed' | 'disabled' | 'error'

  const connection = await getDatabasePool().getConnection()
  try {
    await connection.beginTransaction()
    const [rows] = await connection.execute<(RowDataPacket & { name: string })[]>(
      'SELECT name FROM admin_applications WHERE id = ? FOR UPDATE',
      [id],
    )
    if (!rows.length) {
      await connection.rollback()
      return adminJson({ error: 'No se encontró la aplicación.' }, 404)
    }
    await connection.execute('UPDATE admin_applications SET status = ? WHERE id = ?', [status, id])
    await writeAdminAudit(connection, {
      actorId: authorization.session.user.id,
      actorEmail: authorization.session.user.email,
      action: 'application.status_changed',
      entityType: 'application',
      entityId: String(id),
      details: { name: rows[0].name, status: String(body.status) },
    })
    await connection.commit()
    return adminJson({ data: { id, status: body.status } })
  } catch (error) {
    await connection.rollback().catch(() => undefined)
    return safeErrorResponse(error)
  } finally {
    connection.release()
  }
}
