import { NextResponse } from 'next/server'
import { requirePermission, safeErrorResponse } from '@/lib/admin-api'
import { getDatabasePool, getLocalDatabaseDiagnostics } from '@/lib/db'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

export async function GET(request: Request) {
  const authorization = await requirePermission(request, 'admin.dashboard.read')
  if (authorization.response || !authorization.session) return authorization.response

  try {
    const pool = getDatabasePool()
    const [userRows] = await pool.execute(
      "SELECT COUNT(DISTINCT u.id) AS total, COUNT(DISTINCT CASE WHEN COALESCE(c.status, 'active') = 'active' THEN u.id END) AS active, COUNT(DISTINCT CASE WHEN c.status = 'suspended' THEN u.id END) AS suspended, COUNT(DISTINCT CASE WHEN r.name IN ('ADMIN', 'SUPER_ADMIN') THEN u.id END) AS administrators, COUNT(DISTINCT CASE WHEN r.name = 'SUPER_ADMIN' THEN u.id END) AS superAdmins FROM \"user\" u LEFT JOIN admin_user_controls c ON c.user_id = u.id LEFT JOIN auth_user_roles ur ON ur.user_id = u.id LEFT JOIN roles r ON r.id = ur.role_id",
    )
    const [moduleRows] = await pool.execute(
      'SELECT COUNT(*) AS total, COALESCE(SUM(CASE WHEN is_enabled = 1 THEN 1 ELSE 0 END), 0) AS enabled FROM modules',
    )
    const [serviceRows] = await pool.execute(
      "SELECT COUNT(*) AS total, COALESCE(SUM(CASE WHEN status = 'running' THEN 1 ELSE 0 END), 0) AS running, COALESCE(SUM(CASE WHEN status = 'stopped' THEN 1 ELSE 0 END), 0) AS stopped, COALESCE(SUM(CASE WHEN status = 'error' THEN 1 ELSE 0 END), 0) AS errors FROM services",
    )
    const [applicationRows] = await pool.execute(
      "SELECT COUNT(*) AS total, COALESCE(SUM(CASE WHEN status = 'installed' THEN 1 ELSE 0 END), 0) AS installed FROM admin_applications",
    )
    const [migrationRows] = await pool.execute('SELECT COUNT(*) AS total FROM schema_migrations')
    const [activityRows] = await pool.execute(
      'SELECT id, actor_email, action, entity_type, result, details, created_at FROM admin_audit_logs ORDER BY created_at DESC, id DESC LIMIT 8',
    )
    const database = getLocalDatabaseDiagnostics()
    const serviceErrorCount = Number((serviceRows[0] as Record<string, unknown>)?.errors ?? 0)

    return NextResponse.json({
      data: {
        users: userRows[0],
        modules: moduleRows[0],
        services: serviceRows[0],
        applications: applicationRows[0],
        database: {
          status: database.status,
          engine: 'SQLite',
          name: 'zy-local.sqlite',
          sizeBytes: database.sizeBytes,
          migrations: Number((migrationRows[0] as Record<string, unknown>)?.total ?? 0),
        },
        integrations: { status: 'local_only' },
        platform: { status: serviceErrorCount ? 'degraded' : 'operational' },
        recentActivity: activityRows,
        alerts: serviceErrorCount ? [serviceErrorCount + ' servicio(s) requieren atención.'] : [],
      },
    }, { headers: { 'Cache-Control': 'no-store' } })
  } catch (error) {
    return safeErrorResponse(error)
  }
}
