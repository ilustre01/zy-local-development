import 'server-only'
import type { PoolConnection } from 'mysql2/promise'

type AuditEntry = {
  actorId: string | null
  actorEmail: string | null
  action: string
  entityType?: string
  entityId?: string
  details?: Record<string, string | number | boolean | null>
}

export async function writeAdminAudit(connection: PoolConnection, entry: AuditEntry) {
  await connection.execute(
    `INSERT INTO admin_audit_logs
      (actor_user_id, actor_email, action, entity_type, entity_id, details)
     VALUES (?, ?, ?, ?, ?, ?)`,
    [
      entry.actorId,
      entry.actorEmail,
      entry.action,
      entry.entityType ?? null,
      entry.entityId ?? null,
      entry.details ? JSON.stringify(entry.details) : null,
    ],
  )
}
