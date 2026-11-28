import { createConnection, type RowDataPacket } from 'mysql2/promise'
import { NextResponse } from 'next/server'
import { DatabaseConfigurationError, getDatabaseConfig, getDatabasePool, isLocalDatabaseHost } from '@/lib/db'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

const expectedColumns: Record<string, string[]> = {
  user: ['id', 'name', 'email', 'emailVerified', 'createdAt', 'updatedAt', 'username', 'displayUsername'],
  session: ['id', 'expiresAt', 'token', 'userId'],
  account: ['id', 'accountId', 'providerId', 'userId', 'password'],
  verification: ['id', 'identifier', 'value', 'expiresAt'],
  auth_bootstrap: ['singleton_id', 'initialized'],
  auth_user_roles: ['user_id', 'role_id', 'assigned_by', 'assigned_at'],
  admin_user_controls: ['user_id', 'status', 'updated_by', 'updated_at'],
  admin_user_permissions: ['user_id', 'permission_id', 'granted_by', 'granted_at'],
  admin_user_modules: ['user_id', 'module_id', 'granted_by', 'granted_at'],
  admin_audit_logs: ['id', 'actor_user_id', 'actor_email', 'action', 'entity_type', 'entity_id', 'result', 'details', 'created_at'],
  admin_applications: ['id', 'name', 'app_type', 'url', 'status', 'created_at', 'updated_at'],
  roles: ['id', 'name', 'description', 'is_system', 'created_at'],
  users: ['id', 'username', 'email', 'password_hash', 'status', 'last_login_at', 'created_at', 'updated_at'],
  user_roles: ['user_id', 'role_id', 'assigned_at'],
  permissions: ['id', 'permission_key', 'description'],
  role_permissions: ['role_id', 'permission_id'],
  modules: ['id', 'slug', 'name', 'description', 'is_enabled', 'sort_order', 'created_at'],
  services: ['id', 'slug', 'name', 'service_type', 'local_url', 'status', 'last_checked_at', 'created_at'],
  settings: ['setting_key', 'setting_value', 'is_sensitive', 'updated_at'],
  activity_logs: ['id', 'user_id', 'action', 'entity_type', 'entity_id', 'details', 'ip_address', 'created_at'],
}

function errorCode(error: unknown): string | undefined {
  if (error && typeof error === 'object' && 'code' in error && typeof error.code === 'string') {
    return error.code
  }
  return undefined
}

function failedStatus(code?: string): string {
  if (code === 'ER_ACCESS_DENIED_ERROR' || code === 'ER_DBACCESS_DENIED_ERROR') return 'access_denied'
  if (code === 'ENOTFOUND' || code === 'EAI_AGAIN' || code === 'ECONNREFUSED' || code === 'ETIMEDOUT' || code === 'EHOSTUNREACH') return 'server_unreachable'
  return 'query_failed'
}

function response(body: Record<string, unknown>, status = 200) {
  return NextResponse.json(body, { status, headers: { 'Cache-Control': 'no-store' } })
}

export async function GET() {
  const checkedAt = new Date().toISOString()
  let config
  try {
    config = getDatabaseConfig()
  } catch (error) {
    if (error instanceof DatabaseConfigurationError) {
      console.error('[health] Database configuration is incomplete.', { missingKeys: error.missingKeys })
      return response({
        status: 'error',
        database: 'misconfigured',
        message: 'Completa las variables DB_* del servidor. DB_PASSWORD puede quedar vacía solo si XAMPP realmente no tiene contraseña.',
        missingConfigKeys: error.missingKeys,
        checks: { server: 'not_checked', database: 'not_checked', query: 'not_checked', tables: 'not_checked' },
        missingTables: [],
        missingColumns: {},
        checkedAt,
      })
    }
    return response({ status: 'error', database: 'query_failed', message: 'No se pudo validar la configuración.', checkedAt })
  }

  if (process.env.VERCEL === '1' && isLocalDatabaseHost(config.host)) {
    return response({
      status: 'error',
      database: 'local_database_unavailable',
      message: 'La base XAMPP en localhost solo es accesible desde el PC donde se ejecuta Next.js. El runtime de Vercel no puede alcanzar ese equipo; ejecuta ZY LOCAL localmente. No se abrieron puertos ni se crearon túneles.',
      checks: { server: 'not_reachable_from_vercel', database: 'not_checked', query: 'not_checked', tables: 'not_checked' },
      missingTables: [],
      missingColumns: {},
      checkedAt,
    })
  }

  let probe: Awaited<ReturnType<typeof createConnection>> | undefined
  try {
    probe = await createConnection({
      host: config.host,
      port: config.port,
      user: config.user,
      password: config.password,
      connectTimeout: 4_000,
      charset: 'utf8mb4',
    })
    await probe.execute('SELECT 1')

    const [schemaRows] = await probe.execute<RowDataPacket[]>(
      'SELECT SCHEMA_NAME FROM INFORMATION_SCHEMA.SCHEMATA WHERE SCHEMA_NAME = ?',
      [config.database],
    )
    if (schemaRows.length === 0) {
      return response({
        status: 'error',
        database: 'database_missing',
        message: 'El servidor MySQL responde, pero la base de datos configurada no existe o no es visible para este usuario.',
        checks: { server: 'connected', database: 'missing', query: 'passed', tables: 'not_checked' },
        tableCount: 0,
        missingTables: Object.keys(expectedColumns),
        missingColumns: {},
        checkedAt,
      })
    }

    const pool = getDatabasePool()
    await pool.execute('SELECT 1')
    const [tableRows] = await pool.execute<RowDataPacket[]>(
      'SELECT TABLE_NAME FROM INFORMATION_SCHEMA.TABLES WHERE TABLE_SCHEMA = DATABASE() AND TABLE_TYPE = ?',
      ['BASE TABLE'],
    )
    const tableNames = new Set(tableRows.map((row) => String(row.TABLE_NAME)))
    const missingTables = Object.keys(expectedColumns).filter((table) => !tableNames.has(table))
    const [columnRows] = await pool.execute<RowDataPacket[]>(
      'SELECT TABLE_NAME, COLUMN_NAME FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_SCHEMA = DATABASE()',
    )
    const columnsByTable = new Map<string, Set<string>>()
    for (const row of columnRows) {
      const table = String(row.TABLE_NAME)
      const columns = columnsByTable.get(table) ?? new Set<string>()
      columns.add(String(row.COLUMN_NAME))
      columnsByTable.set(table, columns)
    }
    const missingColumns = Object.fromEntries(
      Object.entries(expectedColumns)
        .map(([table, columns]) => [table, columns.filter((column) => !columnsByTable.get(table)?.has(column))])
        .filter(([, columns]) => (columns as string[]).length > 0),
    )
    const schemaComplete = missingTables.length === 0 && Object.keys(missingColumns).length === 0

    return response({
      status: schemaComplete ? 'ok' : 'error',
      database: schemaComplete ? 'connected' : 'schema_incomplete',
      message: schemaComplete
        ? 'Conexión y tablas requeridas verificadas.'
        : 'La conexión funciona, pero faltan tablas o columnas. Ejecuta las migraciones y vuelve a comprobar.',
      checks: { server: 'connected', database: 'exists', query: 'passed', tables: schemaComplete ? 'ready' : 'incomplete' },
      tableCount: tableNames.size,
      missingTables,
      missingColumns,
      checkedAt,
    })
  } catch (error) {
    const code = errorCode(error)
    const database = failedStatus(code)
    console.error('[health] Database diagnostic failed.', { code: code ?? 'unknown', database })
    return response({
      status: 'error',
      database,
      message: database === 'access_denied'
        ? 'MySQL rechazó el usuario o la contraseña configurados.'
        : database === 'server_unreachable'
          ? 'No se pudo alcanzar el servidor MySQL desde este proceso de Next.js.'
          : 'No se pudo completar la consulta de diagnóstico.',
      checks: { server: database === 'server_unreachable' ? 'unreachable' : 'failed', database: 'not_checked', query: 'failed', tables: 'not_checked' },
      missingTables: [],
      missingColumns: {},
      checkedAt,
    })
  } finally {
    await probe?.end().catch(() => undefined)
  }
}
