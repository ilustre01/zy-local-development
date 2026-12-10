import { getDatabasePool } from '@/lib/db'
import { adminJson, requireSameOrigin, requireSuperAdmin, safeErrorResponse } from '@/lib/admin-api'
import { queueCoreServerRestart, readServiceAgentSnapshot } from '@/lib/service-agent'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

export async function POST(request: Request) {
  const authorization = await requireSuperAdmin(request)
  if (authorization.response || !authorization.session) return authorization.response

  const originError = requireSameOrigin(request)
  if (originError) return originError

  try {
    const body: unknown = await request.json().catch(() => null)
    if (!body || typeof body !== 'object' || Array.isArray(body)) {
      return adminJson({ error: 'El cuerpo de la solicitud no es válido.' }, 400)
    }

    if ((body as Record<string, unknown>).action !== 'restart-core') {
      return adminJson({ error: 'La acción solicitada no está permitida.' }, 400)
    }

    const agent = await readServiceAgentSnapshot()
    if (!agent.online || !agent.coreServerRunning || !agent.capabilities.includes('restart-core')) {
      return adminJson({
        error: 'El agente de Windows no está disponible. Este control solo funciona desde la aplicación de escritorio ZY LOCAL.',
      }, 503)
    }

    const queued = await queueCoreServerRestart(authorization.session.user.id)
    await getDatabasePool().execute(
      "INSERT INTO admin_audit_logs (actor_user_id, actor_email, action, entity_type, entity_id, result, details) VALUES (?, ?, 'service-agent.restart-core.queued', 'service', 'zy-local-core', 'success', ?)",
      [
        authorization.session.user.id,
        authorization.session.user.email ?? null,
        JSON.stringify({ commandId: queued.commandId, expiresAt: queued.expiresAt }),
      ],
    )

    return adminJson({
      data: { commandId: queued.commandId, status: 'queued' },
      message: 'Reinicio enviado al agente local. La interfaz se reconectará cuando el servidor vuelva a estar disponible.',
    }, 202)
  } catch (error) {
    return safeErrorResponse(error)
  }
}
