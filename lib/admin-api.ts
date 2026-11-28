import 'server-only'
import { NextResponse } from 'next/server'
import type { RowDataPacket } from 'mysql2/promise'
import { authorizeRequest, isSuperAdmin, type ZyPermission } from '@/lib/authz'

export function adminJson(data: unknown, status = 200) {
  return NextResponse.json(data, { status, headers: { 'Cache-Control': 'no-store' } })
}

export async function requirePermission(request: Request, permission: ZyPermission) {
  return authorizeRequest(request, permission)
}

export async function requireSuperAdmin(request: Request) {
  const authorization = await authorizeRequest(request, 'admin.dashboard.read')
  if (authorization.response || !authorization.session) return authorization

  if (!(await isSuperAdmin(authorization.session.user.id))) {
    return {
      session: null,
      response: adminJson({ error: 'Solo SUPER_ADMIN puede realizar esta operación.' }, 403),
    }
  }

  return authorization
}

export function requireSameOrigin(request: Request) {
  const origin = request.headers.get('origin')
  const host = request.headers.get('x-forwarded-host')?.split(',')[0]?.trim() || request.headers.get('host')
  const forwardedProtocol = request.headers.get('x-forwarded-proto')?.split(',')[0]?.trim()
  const protocol = forwardedProtocol || new URL(request.url).protocol.replace(':', '')
  if (!origin || !host || origin !== `${protocol}://${host}`) {
    return adminJson({ error: 'Origen de solicitud no válido.' }, 403)
  }
  return null
}

export function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

export function safeErrorResponse(error: unknown) {
  const code = error && typeof error === 'object' && 'code' in error && typeof error.code === 'string'
    ? error.code
    : undefined
  console.error('[admin] Database operation failed.', { code: code ?? 'unknown' })
  try {
    void import('@/lib/db').then(({ getDatabasePool }) => getDatabasePool().execute(
      `INSERT INTO admin_audit_logs (actor_user_id, action, entity_type, result, details)
       VALUES (NULL, 'admin.api.error', 'system', 'failure', ?)` ,
      [JSON.stringify({ code: code ?? 'unknown' })],
    )).catch(() => undefined)
  } catch {
    // Database outages are also reported by the application logger.
  }
  return adminJson({ error: 'No se pudo completar la operación administrativa.' }, 503)
}

export type ExistsRow = RowDataPacket & { exists: number }
