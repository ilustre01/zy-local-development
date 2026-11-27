import 'server-only'
import { NextResponse } from 'next/server'
import type { RowDataPacket } from 'mysql2/promise'
import { auth } from '@/lib/auth'
import { getDatabasePool } from '@/lib/db'

export type ZyPermission = 'modules.read' | 'modules.manage'

export async function hasPermission(userId: string, permission: ZyPermission) {
  const [rows] = await getDatabasePool().execute<(RowDataPacket & { allowed: number })[]>(
    `SELECT 1 AS allowed
     FROM auth_user_roles AS user_role
     INNER JOIN role_permissions AS role_permission ON role_permission.role_id = user_role.role_id
     INNER JOIN permissions ON permissions.id = role_permission.permission_id
     WHERE user_role.user_id = ? AND permissions.permission_key = ?
     LIMIT 1`,
    [userId, permission],
  )

  return rows.length > 0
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
