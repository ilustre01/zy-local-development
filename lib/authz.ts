import 'server-only'

import { NextResponse } from 'next/server'
import { auth } from '@/lib/auth'
import { getDatabasePool } from '@/lib/db'
import type { ZyRow } from '@/lib/db-types'

export const zyPermissions = [
  'admin.dashboard.read', 'admin.users.read', 'admin.users.manage',
  'admin.administrators.manage', 'admin.modules.read', 'admin.modules.manage',
  'admin.settings.read', 'admin.settings.manage', 'admin.services.read',
  'admin.audit.read', 'admin.database.read', 'admin.applications.read',
  'admin.applications.manage', 'admin.backups.read',
] as const

export type ZyPermission = (typeof zyPermissions)[number]

export async function isSuperAdmin(userId: string) {
  const [rows] = await getDatabasePool().execute<ZyRow[]>(
    "SELECT 1 AS allowed FROM auth_user_roles ur JOIN roles r ON r.id = ur.role_id LEFT JOIN admin_user_controls c ON c.user_id = ur.user_id WHERE ur.user_id = ? AND r.name = 'SUPER_ADMIN' AND COALESCE(c.status, 'active') = 'active' LIMIT 1",
    [userId],
  )
  return rows.length > 0
}

export async function hasPermission(userId: string, permission: ZyPermission) {
  if (permission === 'admin.administrators.manage') return isSuperAdmin(userId)
  const [rows] = await getDatabasePool().execute<ZyRow[]>(
    "SELECT 1 AS allowed FROM permissions p WHERE p.permission_key = ? AND COALESCE((SELECT c.status FROM admin_user_controls c WHERE c.user_id = ? LIMIT 1), 'active') = 'active' AND (EXISTS (SELECT 1 FROM auth_user_roles ur JOIN role_permissions rp ON rp.role_id = ur.role_id WHERE ur.user_id = ? AND rp.permission_id = p.id) OR EXISTS (SELECT 1 FROM auth_user_roles ur JOIN roles r ON r.id = ur.role_id JOIN admin_user_permissions g ON g.user_id = ur.user_id WHERE ur.user_id = ? AND r.name = 'ADMIN' AND g.permission_id = p.id)) LIMIT 1",
    [permission, userId, userId, userId],
  )
  return rows.length > 0
}

export async function getUserPermissionKeys(userId: string): Promise<string[]> {
  const [rows] = await getDatabasePool().execute<ZyRow[]>(
    "SELECT DISTINCT p.permission_key FROM permissions p WHERE p.permission_key <> 'admin.administrators.manage' AND COALESCE((SELECT c.status FROM admin_user_controls c WHERE c.user_id = ? LIMIT 1), 'active') = 'active' AND (EXISTS (SELECT 1 FROM auth_user_roles ur JOIN role_permissions rp ON rp.role_id = ur.role_id WHERE ur.user_id = ? AND rp.permission_id = p.id) OR EXISTS (SELECT 1 FROM auth_user_roles ur JOIN roles r ON r.id = ur.role_id JOIN admin_user_permissions g ON g.user_id = ur.user_id WHERE ur.user_id = ? AND r.name = 'ADMIN' AND g.permission_id = p.id)) ORDER BY p.permission_key",
    [userId, userId, userId],
  )
  const keys = rows.map((row) => String(row.permission_key))
  return (await isSuperAdmin(userId)) ? [...new Set([...keys, 'admin.administrators.manage'])].sort() : keys
}

export async function authorizeRequest(request: Request, permission: ZyPermission) {
  try {
    const session = await auth.api.getSession({ headers: request.headers })
    if (!session?.user) {
      return { session: null, response: NextResponse.json({ error: 'Autenticación requerida.' }, { status: 401 }) }
    }
    if (!(await hasPermission(session.user.id, permission))) {
      return { session: null, response: NextResponse.json({ error: 'No tienes permiso para esta operación.' }, { status: 403 }) }
    }
    return { session, response: null }
  } catch {
    return { session: null, response: NextResponse.json({ error: 'El servicio de autenticación no está disponible.' }, { status: 503 }) }
  }
}
