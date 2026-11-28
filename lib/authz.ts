import 'server-only'
import { NextResponse } from 'next/server'
import type { RowDataPacket } from 'mysql2/promise'
import { auth } from '@/lib/auth'
import { getDatabasePool } from '@/lib/db'

export const zyPermissions = [
  'admin.dashboard.read',
  'admin.users.read',
  'admin.users.manage',
  'admin.administrators.manage',
  'admin.modules.read',
  'admin.modules.manage',
  'admin.settings.read',
  'admin.settings.manage',
  'admin.services.read',
  'admin.audit.read',
  'admin.database.read',
  'admin.applications.read',
  'admin.applications.manage',
  'admin.backups.read',
] as const

export type ZyPermission = (typeof zyPermissions)[number]

export async function isSuperAdmin(userId: string) {
  const [rows] = await getDatabasePool().execute<(RowDataPacket & { allowed: number })[]>(
    `SELECT 1 AS allowed
     FROM auth_user_roles AS user_role
     INNER JOIN roles ON roles.id = user_role.role_id
     LEFT JOIN admin_user_controls AS controls ON controls.user_id = user_role.user_id
     WHERE user_role.user_id = ? AND roles.name = 'SUPER_ADMIN'
       AND COALESCE(controls.status, 'active') = 'active'
     LIMIT 1`,
    [userId],
  )
  return rows.length > 0
}

export async function hasPermission(userId: string, permission: ZyPermission) {
  const [rows] = await getDatabasePool().execute<(RowDataPacket & { allowed: number })[]>(
    `SELECT 1 AS allowed
     FROM permissions
     LEFT JOIN role_permissions ON role_permissions.permission_id = permissions.id
     LEFT JOIN auth_user_roles ON auth_user_roles.role_id = role_permissions.role_id
     LEFT JOIN admin_user_permissions ON admin_user_permissions.permission_id = permissions.id
     LEFT JOIN admin_user_controls ON admin_user_controls.user_id = ?
     WHERE permissions.permission_key = ?
       AND COALESCE(admin_user_controls.status, 'active') = 'active'
       AND (auth_user_roles.user_id = ? OR admin_user_permissions.user_id = ?)
     LIMIT 1`,
    [userId, permission, userId, userId],
  )
  return rows.length > 0
}

export async function getUserPermissionKeys(userId: string): Promise<string[]> {
  const [rows] = await getDatabasePool().execute<(RowDataPacket & { permission_key: string })[]>(
    `SELECT DISTINCT permissions.permission_key
     FROM permissions
     LEFT JOIN role_permissions ON role_permissions.permission_id = permissions.id
     LEFT JOIN auth_user_roles ON auth_user_roles.role_id = role_permissions.role_id
     LEFT JOIN admin_user_permissions ON admin_user_permissions.permission_id = permissions.id
     LEFT JOIN admin_user_controls ON admin_user_controls.user_id = ?
     WHERE COALESCE(admin_user_controls.status, 'active') = 'active'
       AND (auth_user_roles.user_id = ? OR admin_user_permissions.user_id = ?)
     ORDER BY permissions.permission_key`,
    [userId, userId, userId],
  )
  return rows.map((row) => row.permission_key)
}

export async function authorizeRequest(request: Request, permission: ZyPermission) {
  try {
    const session = await auth.api.getSession({ headers: request.headers })
    if (!session?.user) {
      return {
        session: null,
        response: NextResponse.json({ error: 'Autenticación requerida.' }, { status: 401 }),
      }
    }

    if (!(await hasPermission(session.user.id, permission))) {
      return {
        session: null,
        response: NextResponse.json({ error: 'No tienes permiso para esta operación.' }, { status: 403 }),
      }
    }

    return { session, response: null }
  } catch {
    return {
      session: null,
      response: NextResponse.json(
        { error: 'El servicio de autenticación no está disponible.' },
        { status: 503 },
      ),
    }
  }
}
