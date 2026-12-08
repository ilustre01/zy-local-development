import type { RowDataPacket } from '@/lib/db-types'
import { adminJson, requirePermission, safeErrorResponse } from '@/lib/admin-api'
import { getDatabasePool } from '@/lib/db'
import { getLocalRuntimeDiagnostics } from '@/lib/runtime'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

export async function GET(request: Request) {
  const authorization = await requirePermission(request, 'admin.services.read')
  if (authorization.response || !authorization.session) return authorization.response

  try {
    const [rows] = await getDatabasePool().execute<(RowDataPacket & {
      slug: string
      name: string
      service_type: string
      status: string
      last_checked_at: Date | null
      configured: number
    })[]>(
      `SELECT slug, name, service_type, status, last_checked_at,
        CASE WHEN local_url IS NULL OR local_url = '' THEN 0 ELSE 1 END AS configured
       FROM services ORDER BY name`,
    )
    const runtime = getLocalRuntimeDiagnostics()
    const embeddedServer = {
      slug: 'zy-local-core',
      name: 'Servidor integrado ZY LOCAL',
      service_type: 'Node.js / Next.js',
      status: runtime.status,
      local_url: runtime.port === null ? null : `http://${runtime.host}:${runtime.port}`,
      last_checked_at: new Date().toISOString(),
      configured: runtime.port === null ? 0 : 1,
      process_id: runtime.processId,
      uptime_seconds: runtime.uptimeSeconds,
    }
    const registeredServices = rows.filter((row) => row.slug !== embeddedServer.slug)

    return adminJson({
      data: [embeddedServer, ...registeredServices],
      runtime,
      actions: {
        start: false,
        stop: false,
        restart: false,
        reason: 'El servidor integrado está activo y supervisado por Electron. Los servicios adicionales necesitan un agente local específico; no se ejecutan comandos arbitrarios desde el panel.',
      },
    })
  } catch (error) {
    return safeErrorResponse(error)
  }
}
