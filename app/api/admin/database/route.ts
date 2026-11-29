import type { RowDataPacket } from 'mysql2/promise'
import { adminJson, requirePermission } from '@/lib/admin-api'
import { getDatabasePool } from '@/lib/db'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

const requiredMigrations = ['001_core_schema', '002_master_admin', '003_unified_zy_local']
const requiredTables = [
  'users', 'user_roles', 'activity_logs', 'schema_migrations', 'user', 'session', 'account',
  'verification', 'auth_bootstrap', 'auth_user_roles', 'roles', 'permissions', 'role_permissions',
  'modules', 'services', 'settings', 'admin_user_controls', 'admin_user_permissions',
  'admin_user_modules', 'admin_audit_logs', 'admin_applications',
]

function databaseFailure(error: unknown) {
  const code = error && typeof error === 'object' && 'code' in error && typeof error.code === 'string'
    ? error.code
    : undefined
  const accessDenied = code === 'ER_ACCESS_DENIED_ERROR' || code === 'ER_DBACCESS_DENIED_ERROR'
  const unavailable = ['ECONNREFUSED', 'ETIMEDOUT', 'EHOSTUNREACH', 'ENOTFOUND', 'EAI_AGAIN'].includes(code ?? '')
  console.error('[admin/database] Diagnostic query failed.', { code: code ?? 'unknown' })
  return adminJson({
    error: accessDenied
      ? 'MySQL rechazó el usuario o sus permisos.'
      : unavailable
        ? 'No se pudo alcanzar MySQL/MariaDB desde Next.js.'
        : 'Falló una consulta del diagnóstico. Comprueba el esquema y los permisos de lectura.',
    code: accessDenied ? 'access_denied' : unavailable ? 'server_unreachable' : 'query_failed',
  }, 503)
}

export async function GET(request: Request) {
  const authorization = await requirePermission(request, 'admin.database.read')
  if (authorization.response || !authorization.session) return authorization.response

  try {
    const pool = getDatabasePool()
    const [statusRows] = await pool.execute<(RowDataPacket & {
      engine: string | null
      version: string
      database: string
    })[]>(
      'SELECT VERSION() AS version, DATABASE() AS `database`, @@default_storage_engine AS engine',
    )
    const [tableRows] = await pool.execute<(RowDataPacket & {
      table_name: string
      engine: string | null
      data_bytes: number | string | null
      index_bytes: number | string | null
    })[]>(
      `SELECT TABLE_NAME AS table_name, ENGINE AS engine,
        COALESCE(DATA_LENGTH, 0) AS data_bytes, COALESCE(INDEX_LENGTH, 0) AS index_bytes
       FROM INFORMATION_SCHEMA.TABLES WHERE TABLE_SCHEMA = DATABASE() AND TABLE_TYPE = 'BASE TABLE'
       ORDER BY TABLE_NAME`,
    )
    const [migrationTableRows] = await pool.execute<RowDataPacket[]>(
      `SELECT TABLE_NAME FROM INFORMATION_SCHEMA.TABLES
       WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ? AND TABLE_TYPE = ?`,
      ['schema_migrations', 'BASE TABLE'],
    )
    const migrationsTableExists = migrationTableRows.length > 0
    const [migrationRows] = migrationsTableExists
      ? await pool.execute<(RowDataPacket & { version: string; applied_at: Date })[]>(
          'SELECT version, applied_at FROM schema_migrations ORDER BY applied_at DESC, version DESC',
        )
      : [[] as (RowDataPacket & { version: string; applied_at: Date })[]]
    const existingTableNames = new Set(tableRows.map((table) => String(table.table_name)))
    const missingTables = requiredTables.filter((tableName) => !existingTableNames.has(tableName))
    const migrations = migrationRows.map((migration) => ({
      version: String(migration.version),
      appliedAt: migration.applied_at,
    }))
    const appliedVersions = new Set(migrations.map((migration) => migration.version))
    const pendingMigrations = requiredMigrations.filter((version) => !appliedVersions.has(version))
    return adminJson({
      data: {
        status: 'connected',
        engine: statusRows[0]?.engine ?? 'unknown',
        version: statusRows[0]?.version ?? 'unknown',
        database: statusRows[0]?.database ?? null,
        tableCount: tableRows.length,
        sizeBytes: tableRows.reduce((total, table) => total + Number(table.data_bytes ?? 0) + Number(table.index_bytes ?? 0), 0),
        migrationsTableExists,
        migrations,
        pendingMigrations,
        missingTables,
        tables: tableRows.map((table) => ({
          name: table.table_name,
          engine: table.engine,
          sizeBytes: Number(table.data_bytes ?? 0) + Number(table.index_bytes ?? 0),
        })),
      },
    })
  } catch (error) {
    return databaseFailure(error)
  }
}
