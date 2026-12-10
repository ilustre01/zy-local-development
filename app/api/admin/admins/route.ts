import type { ResultSetHeader, RowDataPacket } from '@/lib/db-types'
import { adminJson, isPlainObject, requireSuperAdmin, requireSameOrigin, safeErrorResponse } from '@/lib/admin-api'
import { zyPermissions } from '@/lib/authz'
import { writeAdminAudit } from '@/lib/admin-audit'
import { getDatabasePool } from '@/lib/db'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

export async function GET(request: Request) {
  const authorization = await requireSuperAdmin(request)
  if (authorization.response || !authorization.session) return authorization.response

  try {
    const [rows] = await getDatabasePool().execute<(RowDataPacket & {
      id: string
      name: string
      email: string
      status: string
      permissions: string | null
      modules: string | null
    })[]>(
      `SELECT users.id, users.name, users.email, COALESCE(controls.status, 'active') AS status,
        (SELECT GROUP_CONCAT(permission_key) FROM (
           SELECT DISTINCT permissions.permission_key FROM admin_user_permissions grants
           JOIN permissions ON permissions.id = grants.permission_id
           WHERE grants.user_id = users.id ORDER BY permissions.permission_key
         ) AS assigned_permissions) AS permissions,
        (SELECT GROUP_CONCAT(slug) FROM (
           SELECT DISTINCT modules.slug FROM admin_user_modules grants
           JOIN modules ON modules.id = grants.module_id
           WHERE grants.user_id = users.id ORDER BY modules.slug
         ) AS assigned_modules) AS modules
       FROM \`user\` users
       JOIN auth_user_roles user_roles ON user_roles.user_id = users.id
       JOIN roles ON roles.id = user_roles.role_id
       LEFT JOIN admin_user_controls controls ON controls.user_id = users.id
       WHERE roles.name = 'ADMIN'
       ORDER BY users.name, users.email`,
    )
    return adminJson({ data: rows, availablePermissions: zyPermissions.filter((permission) => permission !== 'admin.administrators.manage') })
  } catch (error) {
    return safeErrorResponse(error)
  }
}

export async function POST(request: Request) {
  const originError = requireSameOrigin(request)
  if (originError) return originError
  const authorization = await requireSuperAdmin(request)
  if (authorization.response || !authorization.session) return authorization.response

  let body: unknown
  try {
    body = await request.json()
  } catch {
    return adminJson({ error: 'Solicitud inválida.' }, 400)
  }
  if (!isPlainObject(body)
    || typeof body.userId !== 'string'
    || body.userId.length < 1 || body.userId.length > 36
    || typeof body.enabled !== 'boolean'
    || !Array.isArray(body.permissions)
    || !body.permissions.every((item) => typeof item === 'string')
    || !Array.isArray(body.modules)
    || !body.modules.every((item) => typeof item === 'string')) {
    return adminJson({ error: 'La asignación administrativa no es válida.' }, 400)
  }

  const permissions = [...new Set(body.permissions as string[])]
  const modules = [...new Set(body.modules as string[])]
  if (permissions.some((permission) => !zyPermissions.includes(permission as (typeof zyPermissions)[number]) || permission === 'admin.administrators.manage')) {
    return adminJson({ error: 'La selección de permisos incluye una autorización no delegable.' }, 400)
  }
  if (!body.enabled && (permissions.length || modules.length)) {
    return adminJson({ error: 'Revoca primero el rol y no envíes permisos residuales.' }, 400)
  }

  const connection = await getDatabasePool().getConnection()
  try {
    await connection.beginTransaction()
    const [targets] = await connection.execute<(RowDataPacket & { id: string; is_super: number })[]>(
      `SELECT users.id,
        EXISTS(SELECT 1 FROM auth_user_roles ur JOIN roles r ON r.id = ur.role_id
               WHERE ur.user_id = users.id AND r.name = 'SUPER_ADMIN') AS is_super
       FROM \`user\` users WHERE users.id = ? FOR UPDATE`,
      [body.userId],
    )
    if (!targets.length) {
      await connection.rollback()
      return adminJson({ error: 'No se encontró el usuario.' }, 404)
    }
    if (Boolean(targets[0].is_super) || body.userId === authorization.session.user.id) {
      await connection.rollback()
      return adminJson({ error: 'La asignación de SUPER_ADMIN está protegida.' }, 403)
    }

    if (body.enabled) {
      await connection.execute(
        'INSERT IGNORE INTO auth_user_roles (user_id, role_id, assigned_by) SELECT ?, id, ? FROM roles WHERE name = ?',
        [body.userId, authorization.session.user.id, 'ADMIN'],
      )
      await connection.execute(
        `INSERT INTO admin_user_controls (user_id, status, updated_by) VALUES (?, 'active', ?)
         ON DUPLICATE KEY UPDATE updated_by = VALUES(updated_by)`,
        [body.userId, authorization.session.user.id],
      )
    } else {
      await connection.execute(
        'DELETE FROM auth_user_roles WHERE user_id = ? AND role_id IN (SELECT id FROM roles WHERE name = ?)',
        [body.userId, 'ADMIN'],
      )
    }

    await connection.execute('DELETE FROM admin_user_permissions WHERE user_id = ?', [body.userId])
    await connection.execute('DELETE FROM admin_user_modules WHERE user_id = ?', [body.userId])
    if (body.enabled) {
      for (const permission of permissions) {
        const [grant] = await connection.execute<ResultSetHeader>(
          `INSERT INTO admin_user_permissions (user_id, permission_id, granted_by)
           SELECT ?, id, ? FROM permissions WHERE permission_key = ?`,
          [body.userId, authorization.session.user.id, permission],
        )
        if (grant.affectedRows !== 1) throw new Error('Permission record missing')
      }
      for (const slug of modules) {
        const [grant] = await connection.execute<ResultSetHeader>(
          `INSERT INTO admin_user_modules (user_id, module_id, granted_by)
           SELECT ?, id, ? FROM modules WHERE slug = ?`,
          [body.userId, authorization.session.user.id, slug],
        )
        if (grant.affectedRows !== 1) throw new Error('Module record missing')
      }
    }
    await writeAdminAudit(connection, {
      actorId: authorization.session.user.id,
      actorEmail: authorization.session.user.email,
      action: body.enabled ? 'administrator.assigned' : 'administrator.revoked',
      entityType: 'user',
      entityId: body.userId,
      details: { permissionCount: permissions.length, moduleCount: modules.length },
    })
    await connection.commit()
    return adminJson({ data: { userId: body.userId, enabled: body.enabled } })
  } catch (error) {
    await connection.rollback().catch(() => undefined)
    return safeErrorResponse(error)
  } finally {
    connection.release()
  }
}
