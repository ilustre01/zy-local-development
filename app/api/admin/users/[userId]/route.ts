import type { RowDataPacket } from 'mysql2/promise'
import { getDatabasePool } from '@/lib/db'
import { isSuperAdmin } from '@/lib/authz'
import { adminJson, isPlainObject, requirePermission, requireSameOrigin, safeErrorResponse } from '@/lib/admin-api'
import { writeAdminAudit } from '@/lib/admin-audit'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

type RouteContext = { params: Promise<{ userId: string }> }

export async function PATCH(request: Request, context: RouteContext) {
  const originError = requireSameOrigin(request)
  if (originError) return originError
  const authorization = await requirePermission(request, 'admin.users.manage')
  if (authorization.response || !authorization.session) return authorization.response

  const { userId } = await context.params
  if (!userId || userId.length > 36 || userId === authorization.session.user.id) {
    return adminJson({ error: 'El usuario indicado no se puede modificar.' }, 400)
  }

  let body: unknown
  try {
    body = await request.json()
  } catch {
    return adminJson({ error: 'Solicitud inválida.' }, 400)
  }
  if (!isPlainObject(body) || (body.status !== 'active' && body.status !== 'suspended')) {
    return adminJson({ error: 'Estado no válido.' }, 400)
  }

  const pool = getDatabasePool()
  const connection = await pool.getConnection()
  try {
    await connection.beginTransaction()
    const [targets] = await connection.execute<(RowDataPacket & { id: string; is_super: number; is_admin: number })[]>(
      `SELECT users.id,
        EXISTS(SELECT 1 FROM auth_user_roles ur JOIN roles r ON r.id = ur.role_id
               WHERE ur.user_id = users.id AND r.name = 'SUPER_ADMIN') AS is_super,
        EXISTS(SELECT 1 FROM auth_user_roles ur JOIN roles r ON r.id = ur.role_id
               WHERE ur.user_id = users.id AND r.name IN ('ADMIN', 'secondary_admin', 'primary_admin')) AS is_admin
       FROM \`user\` AS users WHERE users.id = ? FOR UPDATE`,
      [userId],
    )
    if (targets.length === 0) {
      await connection.rollback()
      return adminJson({ error: 'No se encontró el usuario.' }, 404)
    }
    if (Boolean(targets[0].is_super) || (Boolean(targets[0].is_admin) && !(await isSuperAdmin(authorization.session.user.id)))) {
      await connection.rollback()
      return adminJson({ error: 'Solo SUPER_ADMIN puede cambiar el estado de otro administrador.' }, 403)
    }

    await connection.execute(
      `INSERT INTO admin_user_controls (user_id, status, updated_by) VALUES (?, ?, ?)
       ON DUPLICATE KEY UPDATE status = VALUES(status), updated_by = VALUES(updated_by)`,
      [userId, body.status, authorization.session.user.id],
    )
    if (body.status === 'suspended') {
      await connection.execute('DELETE FROM `session` WHERE userId = ?', [userId])
    }
    await writeAdminAudit(connection, {
      actorId: authorization.session.user.id,
      actorEmail: authorization.session.user.email,
      action: body.status === 'suspended' ? 'user.suspended' : 'user.reactivated',
      entityType: 'user',
      entityId: userId,
      details: { status: body.status },
    })
    await connection.commit()
    return adminJson({ data: { id: userId, status: body.status } })
  } catch (error) {
    await connection.rollback().catch(() => undefined)
    return safeErrorResponse(error)
  } finally {
    connection.release()
  }
}
