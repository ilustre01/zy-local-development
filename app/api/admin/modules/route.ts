import type { RowDataPacket } from 'mysql2/promise'
import { getDatabasePool } from '@/lib/db'
import { adminJson, isPlainObject, requirePermission, requireSameOrigin, safeErrorResponse } from '@/lib/admin-api'
import { writeAdminAudit } from '@/lib/admin-audit'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

export async function GET(request: Request) {
  const authorization = await requirePermission(request, 'admin.modules.read')
  if (authorization.response || !authorization.session) return authorization.response

  try {
    const [rows] = await getDatabasePool().execute<(RowDataPacket & {
      slug: string
      name: string
      description: string | null
      is_enabled: number | boolean
      sort_order: number
    })[]>(
      'SELECT slug, name, description, is_enabled, sort_order FROM modules ORDER BY sort_order, id',
    )
    return adminJson({ data: rows })
  } catch (error) {
    return safeErrorResponse(error)
  }
}

export async function PATCH(request: Request) {
  const originError = requireSameOrigin(request)
  if (originError) return originError
  const authorization = await requirePermission(request, 'admin.modules.manage')
  if (authorization.response || !authorization.session) return authorization.response

  let body: unknown
  try {
    body = await request.json()
  } catch {
    return adminJson({ error: 'Solicitud inválida.' }, 400)
  }
  if (!isPlainObject(body) || typeof body.slug !== 'string' || typeof body.enabled !== 'boolean') {
    return adminJson({ error: 'Módulo o estado no válido.' }, 400)
  }
  if (['home', 'control'].includes(body.slug) && !body.enabled) {
    return adminJson({ error: 'Los módulos Home y Control son críticos y no se pueden desactivar.' }, 409)
  }

  const connection = await getDatabasePool().getConnection()
  try {
    await connection.beginTransaction()
    const [modules] = await connection.execute<(RowDataPacket & { slug: string; name: string })[]>(
      'SELECT slug, name FROM modules WHERE slug = ? FOR UPDATE',
      [body.slug],
    )
    if (modules.length === 0) {
      await connection.rollback()
      return adminJson({ error: 'No se encontró el módulo.' }, 404)
    }
    await connection.execute('UPDATE modules SET is_enabled = ? WHERE slug = ?', [body.enabled ? 1 : 0, body.slug])
    await writeAdminAudit(connection, {
      actorId: authorization.session.user.id,
      actorEmail: authorization.session.user.email,
      action: body.enabled ? 'module.enabled' : 'module.disabled',
      entityType: 'module',
      entityId: body.slug,
      details: { name: modules[0].name, enabled: body.enabled },
    })
    await connection.commit()
    return adminJson({ data: { slug: body.slug, enabled: body.enabled } })
  } catch (error) {
    await connection.rollback().catch(() => undefined)
    return safeErrorResponse(error)
  } finally {
    connection.release()
  }
}
