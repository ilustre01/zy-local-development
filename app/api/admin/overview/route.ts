import { NextResponse } from 'next/server'
import type { RowDataPacket } from 'mysql2/promise'
import { requirePermission, safeErrorResponse } from '@/lib/admin-api'
import { getDatabasePool } from '@/lib/db'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

export async function GET(request: Request) {
  const authorization = await requirePermission(request, 'admin.dashboard.read')
  if (authorization.response || !authorization.session) return authorization.response

  try {
    const pool = getDatabasePool()
    const [userRows] = await pool.execute<(RowDataPacket & {
      total: number
      active: number
      suspended: number
      administrators: number
      superAdmins: number
    })[]>(`
      SELECT COUNT(DISTINCT auth_user.id) AS total,
        COUNT(DISTINCT CASE WHEN COALESCE(controls.status, 'active') = 'active' THEN auth_user.id END) AS active,
        COUNT(DISTINCT CASE WHEN controls.status = 'suspended' THEN auth_user.id END) AS suspended,
        COUNT(DISTINCT CASE WHEN roles.name IN ('ADMIN', 'SUPER_ADMIN') THEN auth_user.id END) AS administrators,
        COUNT(DISTINCT CASE WHEN roles.name = 'SUPER_ADMIN' THEN auth_user.id END) AS superAdmins
      FROM \`user\` AS auth_user
      LEFT JOIN admin_user_controls AS controls ON controls.user_id = auth_user.id
      LEFT JOIN auth_user_roles AS user_roles ON user_roles.user_id = auth_user.id
      LEFT JOIN roles ON roles.id = user_roles.role_id`)
    const [moduleRows] = await pool.execute<(RowDataPacket & { total: number; enabled: number })[]>(
      'SELECT COUNT(*) AS total, SUM(CASE WHEN is_enabled = 1 THEN 1 ELSE 0 END) AS enabled FROM modules',
    )
    const [serviceRows] = await pool.execute<(RowDataPacket & { total: number; running: number; stopped: number; errors: number })[]>(
      `SELECT COUNT(*) AS total,
        SUM(CASE WHEN status = 'running' THEN 1 ELSE 0 END) AS running,
        SUM(CASE WHEN status = 'stopped' THEN 1 ELSE 0 END) AS stopped,
        SUM(CASE WHEN status = 'error' THEN 1 ELSE 0 END) AS errors
       FROM services`,
    )
    const [applicationRows] = await pool.execute<(RowDataPacket & { total: number; installed: number })[]>(
      `SELECT COUNT(*) AS total, SUM(CASE WHEN status = 'installed' THEN 1 ELSE 0 END) AS installed
       FROM admin_applications`,
    )
    const [storageRows] = await pool.execute<(RowDataPacket & { bytes: number | string | null })[]>(
      `SELECT COALESCE(SUM(DATA_LENGTH + INDEX_LENGTH), 0) AS bytes
       FROM INFORMATION_SCHEMA.TABLES WHERE TABLE_SCHEMA = DATABASE()`,
    )
    const [migrationRows] = await pool.execute<(RowDataPacket & { total: number })[]>(
      'SELECT COUNT(*) AS total FROM schema_migrations',
    )
    const [activityRows] = await pool.execute<(RowDataPacket & {
      id: number
      actor_email: string | null
      action: string
      entity_type: string | null
      result: string
      details: unknown
      created_at: Date
    })[]>(
      `SELECT id, actor_email, action, entity_type, result, details, created_at
       FROM admin_audit_logs ORDER BY created_at DESC, id DESC LIMIT 8`,
    )

    return NextResponse.json({
      data: {
        users: userRows[0],
        modules: moduleRows[0],
        services: serviceRows[0],
        applications: applicationRows[0],
        database: {
          status: 'connected',
          engine: 'MySQL/MariaDB',
          name: process.env.DB_NAME ?? null,
          sizeBytes: Number(storageRows[0]?.bytes ?? 0),
          migrations: Number(migrationRows[0]?.total ?? 0),
        },
        integrations: { status: 'unknown' },
        platform: { status: Number(serviceRows[0]?.errors ?? 0) ? 'degraded' : 'operational' },
        recentActivity: activityRows,
        alerts: Number(serviceRows[0]?.errors ?? 0) > 0
          ? [`${serviceRows[0].errors} servicio(s) reportan error en la base de datos.`]
          : [],
      },
    }, { headers: { 'Cache-Control': 'no-store' } })
  } catch (error) {
    return safeErrorResponse(error)
  }
}
