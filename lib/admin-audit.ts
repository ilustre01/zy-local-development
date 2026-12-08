import 'server-only'

import type { PoolConnection } from '@/lib/db-types'

type AuditEntry = {
  actorId: string | null
  actorEmail: string | null
  action: string
  entityType?: string
  entityId?: string | number
  result?: 'success' | 'failure'
  details?: Record<string, string | number | boolean | null>
}

export async function writeAdminAudit(connection: PoolConnection, entry: AuditEntry) {
  await connection.execute(
    'INSERT INTO admin_audit_logs (actor_user_id, actor_email, action, entity_type, entity_id, result, details) VALUES (?, ?, ?, ?, ?, ?, ?)',
    [
      entry.actorId,
      entry.actorEmail,
      entry.action,
      entry.entityType ?? null,
      entry.entityId == null ? null : String(entry.entityId),
      entry.result ?? 'success',
      entry.details ? JSON.stringify(entry.details) : null,
    ],
  )
}
