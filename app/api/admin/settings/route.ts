import type { RowDataPacket } from '@/lib/db-types'
import { adminJson, isPlainObject, requirePermission, requireSameOrigin, safeErrorResponse } from '@/lib/admin-api'
import { writeAdminAudit } from '@/lib/admin-audit'
import { getDatabasePool } from '@/lib/db'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

const allowedSettings = new Set([
  'platform.name', 'platform.locale', 'platform.theme', 'platform.logo_url',
  'platform.icon_url', 'platform.default_module', 'platform.access_mode',
])

export async function GET(request: Request) {
  const authorization = await requirePermission(request, 'admin.settings.read')
  if (authorization.response || !authorization.session) return authorization.response

  try {
    const [rows] = await getDatabasePool().execute<(RowDataPacket & {
      setting_key: string
      setting_value: string | null
      updated_at: Date
    })[]>(
      'SELECT setting_key, setting_value, updated_at FROM settings WHERE is_sensitive = 0 ORDER BY setting_key',
    )
    return adminJson({ data: rows })
  } catch (error) {
    return safeErrorResponse(error)
  }
}

export async function PUT(request: Request) {
  const originError = requireSameOrigin(request)
  if (originError) return originError
  const authorization = await requirePermission(request, 'admin.settings.manage')
  if (authorization.response || !authorization.session) return authorization.response

  let body: unknown
  try {
    body = await request.json()
  } catch {
    return adminJson({ error: 'Solicitud inválida.' }, 400)
  }
  if (!isPlainObject(body) || typeof body.key !== 'string' || !allowedSettings.has(body.key)
    || typeof body.value !== 'string' || body.value.length > 500) {
    return adminJson({ error: 'Clave o valor de configuración no válido.' }, 400)
  }
  if (body.key === 'platform.access_mode' && !['private', 'authenticated'].includes(body.value)) {
    return adminJson({ error: 'El modo de acceso no es válido.' }, 400)
  }
  if (body.key === 'platform.locale' && !['es', 'en'].includes(body.value)) {
    return adminJson({ error: 'El idioma no es válido.' }, 400)
  }
  if (body.key === 'platform.theme' && !['dark', 'light', 'system'].includes(body.value)) {
    return adminJson({ error: 'El tema no es válido.' }, 400)
  }

  const connection = await getDatabasePool().getConnection()
  try {
    await connection.beginTransaction()
    const [existing] = await connection.execute<(RowDataPacket & { is_sensitive: number | boolean })[]>(
      'SELECT is_sensitive FROM settings WHERE setting_key = ? FOR UPDATE',
      [body.key],
    )
    if (existing[0]?.is_sensitive) {
      await connection.rollback()
      return adminJson({ error: 'Esta clave está protegida y no puede editarse desde el panel.' }, 403)
    }
    await connection.execute(
      `INSERT INTO settings (setting_key, setting_value, is_sensitive) VALUES (?, ?, 0)
       ON DUPLICATE KEY UPDATE setting_value = VALUES(setting_value), is_sensitive = 0`,
      [body.key, body.value],
    )
    await writeAdminAudit(connection, {
      actorId: authorization.session.user.id,
      actorEmail: authorization.session.user.email,
      action: 'setting.updated',
      entityType: 'setting',
      entityId: body.key,
      details: { key: body.key },
    })
    await connection.commit()
    return adminJson({ data: { key: body.key, value: body.value } })
  } catch (error) {
    await connection.rollback().catch(() => undefined)
    return safeErrorResponse(error)
  } finally {
    connection.release()
  }
}
