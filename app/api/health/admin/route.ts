import type { RowDataPacket } from 'mysql2/promise'
import { NextResponse } from 'next/server'
import { getDatabasePool, isLocalDatabaseHost } from '@/lib/db'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

const requiredMigrations = ['001_core_schema', '002_master_admin', '003_unified_zy_local']

function json(body: Record<string, unknown>, status = 200) {
  return NextResponse.json(body, { status, headers: { 'Cache-Control': 'no-store' } })
}

export async function GET(request: Request) {
  const checkedAt = new Date().toISOString()
  const configuredHost = process.env.DB_HOST?.trim() || (process.env.VERCEL === '1' ? '' : 'localhost')
  const configuredDatabase = process.env.DB_NAME?.trim() || (process.env.VERCEL === '1' ? '' : 'zy_local_db')
  if (configuredDatabase !== 'zy_local_db') {
    return json({
      status: 'error',
      database: 'database_mismatch',
      message: 'ZY LOCAL solo permite la base local zy_local_db. Corrige DB_NAME y reinicia Next.js.',
      configuredDatabase,
      checks: { server: 'not_checked', query: 'not_checked', database: 'mismatch', migrations: 'not_checked' },
      checkedAt,
    }, 503)
  }
  if (process.env.VERCEL === '1' || !isLocalDatabaseHost(configuredHost)) {
    return json({
      status: 'error',
      database: 'local_database_unavailable',
      message: 'El diagnóstico administrativo solo permite MySQL en localhost desde Next.js local. Vercel y los hosts externos se bloquean sin intentar conexión; ejecuta la comprobación junto a XAMPP.',
      checks: { server: 'not_reachable_from_vercel', query: 'not_checked', database: 'not_checked', migrations: 'not_checked' },
      checkedAt,
    }, 503)
  }

  let authorizeRequest: typeof import('@/lib/authz').authorizeRequest
  try {
    ;({ authorizeRequest } = await import('@/lib/authz'))
  } catch {
    return json({ error: 'El servicio de autenticación no está disponible.' }, 503)
  }
  const authorization = await authorizeRequest(request, 'admin.database.read')
  if (authorization.response || !authorization.session) return authorization.response

  try {
    const pool = getDatabasePool()
    const [serverRows] = await pool.execute<(RowDataPacket & {
      version: string
      database: string
      engine: string
    })[]>('SELECT VERSION() AS version, DATABASE() AS `database`, @@default_storage_engine AS engine')
    const [tableRows] = await pool.execute<(RowDataPacket & { table_name: string })[]>(
      `SELECT TABLE_NAME AS table_name
       FROM INFORMATION_SCHEMA.TABLES
       WHERE TABLE_SCHEMA = DATABASE() AND TABLE_TYPE = 'BASE TABLE'
       ORDER BY TABLE_NAME`,
    )
    const tables = new Set(tableRows.map((row) => row.table_name))
    const requiredTables = [
      'user', 'session', 'account', 'verification', 'roles', 'permissions', 'role_permissions',
      'modules', 'services', 'settings', 'auth_bootstrap', 'auth_user_roles', 'admin_user_controls',
      'admin_user_permissions', 'admin_user_modules', 'admin_audit_logs', 'admin_applications', 'schema_migrations',
    ]
    const missingTables = requiredTables.filter((table) => !tables.has(table))
    let migrationCount: number | null = null
    let appliedMigrations: string[] = []
    if (tables.has('schema_migrations')) {
      const [migrationRows] = await pool.execute<(RowDataPacket & { version: string })[]>(
        'SELECT version FROM schema_migrations ORDER BY version',
      )
      appliedMigrations = migrationRows.map((row) => row.version)
      migrationCount = appliedMigrations.length
    }
    const pendingMigrations = requiredMigrations.filter((version) => !appliedMigrations.includes(version))
    const migrationStatus = migrationCount === null
      ? 'table_missing'
      : pendingMigrations.length ? 'pending' : 'current'

    let initialization: string = 'unknown'
    let superAdminExists: boolean | null = null
    if (['auth_bootstrap', 'auth_user_roles', 'roles'].every((table) => tables.has(table))) {
      const [bootstrapRows] = await pool.execute<(RowDataPacket & {
        initialized: number | boolean
        super_admin_exists: number | boolean
      })[]>(
        `SELECT auth_bootstrap.initialized,
          EXISTS(SELECT 1 FROM auth_user_roles
            INNER JOIN roles ON roles.id = auth_user_roles.role_id
            WHERE roles.name = ?) AS super_admin_exists
         FROM auth_bootstrap WHERE singleton_id = 1`,
        ['SUPER_ADMIN'],
      )
      if (!bootstrapRows.length) {
        initialization = 'bootstrap_row_missing'
      } else {
        superAdminExists = Boolean(bootstrapRows[0].super_admin_exists)
        initialization = Boolean(bootstrapRows[0].initialized)
          ? (superAdminExists ? 'initialized' : 'inconsistent_no_super_admin')
          : (superAdminExists ? 'inconsistent_super_admin_exists' : 'pending_owner')
      }
    }

    const schemaComplete = missingTables.length === 0
    const status = !schemaComplete || migrationStatus !== 'current'
      || initialization.startsWith('inconsistent') || initialization === 'bootstrap_row_missing'
      ? 'schema_incomplete'
      : initialization === 'pending_owner' ? 'setup_required' : 'ok'

    return json({
      status,
      database: 'connected',
      checks: {
        server: 'connected',
        query: 'passed',
        database: 'selected',
        tables: schemaComplete ? 'ready' : 'incomplete',
        migrations: migrationStatus,
        initialization,
      },
      engine: serverRows[0]?.engine ?? 'unknown',
      version: serverRows[0]?.version ?? 'unknown',
      databaseName: serverRows[0]?.database ?? null,
      tableCount: tableRows.length,
      tables: tableRows.map((row) => row.table_name),
      missingTables,
      migrations: migrationCount,
      ownerConfigured: Boolean(process.env.ZY_MASTER_ADMIN_EMAIL?.trim()),
      superAdminExists,
      checkedAt,
    })
  } catch (error) {
    const code = error && typeof error === 'object' && 'code' in error && typeof error.code === 'string'
      ? error.code
      : 'unknown'
    console.error('[health/admin] Protected database diagnostic failed.', { code })
    return json({
      status: 'error',
      database: 'unavailable',
      message: 'No se pudo consultar MariaDB/MySQL desde el proceso local de Next.js. Verifica XAMPP, DB_HOST, DB_PORT y los permisos de la cuenta.',
      checks: { server: 'unavailable', query: 'failed', database: 'not_checked', migrations: 'not_checked' },
      checkedAt,
    }, 503)
  }
}
