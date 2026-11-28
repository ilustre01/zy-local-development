import type { ResultSetHeader, RowDataPacket } from 'mysql2/promise'
import { auth } from '@/lib/auth'
import { adminJson, requireSameOrigin, safeErrorResponse } from '@/lib/admin-api'
import { writeAdminAudit } from '@/lib/admin-audit'
import { getDatabasePool } from '@/lib/db'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

export async function POST(request: Request) {
  const originError = requireSameOrigin(request)
  if (originError) return originError

  let session
  try {
    session = await auth.api.getSession({ headers: request.headers })
  } catch {
    return adminJson({ error: 'No se pudo validar la sesión.' }, 503)
  }
  if (!session?.user) return adminJson({ error: 'Autenticación requerida.' }, 401)

  const ownerEmail = process.env.ZY_MASTER_ADMIN_EMAIL?.trim().toLowerCase()
  if (!ownerEmail) return adminJson({ error: 'El propietario debe configurar ZY_MASTER_ADMIN_EMAIL.' }, 503)
  if (session.user.email.toLowerCase() !== ownerEmail) {
    return adminJson({ error: 'Esta cuenta no coincide con el correo designado como propietario.' }, 403)
  }

  const connection = await getDatabasePool().getConnection()
  try {
    await connection.beginTransaction()
    const [bootstrapRows] = await connection.execute<(RowDataPacket & { initialized: number | boolean })[]>(
      'SELECT initialized FROM auth_bootstrap WHERE singleton_id = 1 FOR UPDATE',
    )
    const [existingOwners] = await connection.execute<(RowDataPacket & { id: string })[]>(
      `SELECT auth_user_roles.user_id AS id FROM auth_user_roles
       INNER JOIN roles ON roles.id = auth_user_roles.role_id
       WHERE roles.name = 'SUPER_ADMIN' LIMIT 1`,
    )
    if (!bootstrapRows.length || Boolean(bootstrapRows[0].initialized) || existingOwners.length) {
      await connection.rollback()
      return adminJson({ error: 'El periodo de configuración del propietario ya se cerró.' }, 409)
    }

    await connection.execute('DELETE FROM auth_user_roles WHERE user_id = ?', [session.user.id])
    const [assignment] = await connection.execute<ResultSetHeader>(
      'INSERT INTO auth_user_roles (user_id, role_id) SELECT ?, id FROM roles WHERE name = ?',
      [session.user.id, 'SUPER_ADMIN'],
    )
    if (assignment.affectedRows !== 1) throw new Error('SUPER_ADMIN role missing')
    await connection.execute(
      'UPDATE auth_bootstrap SET initialized = TRUE WHERE singleton_id = 1',
    )
    await connection.execute(
      `INSERT INTO admin_user_controls (user_id, status) VALUES (?, 'active')
       ON DUPLICATE KEY UPDATE status = 'active'`,
      [session.user.id],
    )
    await writeAdminAudit(connection, {
      actorId: session.user.id,
      actorEmail: session.user.email,
      action: 'owner.bootstrap.claimed',
      entityType: 'user',
      entityId: session.user.id,
      details: { role: 'SUPER_ADMIN' },
    })
    await connection.commit()
    return adminJson({ data: { role: 'SUPER_ADMIN' } })
  } catch (error) {
    await connection.rollback().catch(() => undefined)
    return safeErrorResponse(error)
  } finally {
    connection.release()
  }
}
