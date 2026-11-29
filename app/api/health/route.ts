import { createConnection, type RowDataPacket } from 'mysql2/promise'
import { createHash } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { NextResponse } from 'next/server'
import { DatabaseConfigurationError, getDatabaseConfig, getDatabasePool, isLocalDatabaseHost } from '@/lib/db'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

const requiredMigrations = ['001_core_schema', '002_master_admin', '003_unified_zy_local']
const requiredPermissions = [
  'admin.dashboard.read', 'admin.users.read', 'admin.users.manage', 'admin.administrators.manage',
  'admin.modules.read', 'admin.modules.manage', 'admin.settings.read', 'admin.settings.manage',
  'admin.services.read', 'admin.audit.read', 'admin.database.read', 'admin.applications.read',
  'admin.applications.manage', 'admin.backups.read',
]
const expectedIndexes: Record<string, string[]> = {
  users: ['PRIMARY', 'username', 'email', 'idx_users_status'],
  user_roles: ['PRIMARY'], activity_logs: ['PRIMARY', 'idx_activity_created', 'idx_activity_entity'],
  user: ['PRIMARY', 'email', 'username'],
  session: ['PRIMARY', 'token', 'idx_auth_session_user', 'idx_auth_session_expiry'],
  account: ['PRIMARY', 'uq_auth_account_provider', 'idx_auth_account_user'],
  verification: ['PRIMARY', 'idx_auth_verification_identifier', 'idx_auth_verification_expiry'],
  roles: ['PRIMARY', 'name'], permissions: ['PRIMARY', 'permission_key'],
  modules: ['PRIMARY', 'slug', 'idx_modules_enabled_order'],
  services: ['PRIMARY', 'slug', 'idx_services_status'], settings: ['PRIMARY'],
  role_permissions: ['PRIMARY'], auth_bootstrap: ['PRIMARY'],
  auth_user_roles: ['PRIMARY', 'idx_auth_user_roles_role'],
  admin_user_controls: ['PRIMARY', 'idx_admin_user_status'],
  admin_user_permissions: ['PRIMARY', 'idx_admin_user_permission_id'],
  admin_user_modules: ['PRIMARY', 'idx_admin_user_module_id'],
  admin_audit_logs: ['PRIMARY', 'idx_admin_audit_created', 'idx_admin_audit_actor', 'idx_admin_audit_entity'],
  admin_applications: ['PRIMARY', 'uq_admin_applications_name', 'idx_admin_applications_status'],
}
const expectedForeignKeys: Record<string, string[]> = {
  user_roles: ['fk_user_roles_user', 'fk_user_roles_role'], activity_logs: ['fk_activity_user'],
  session: ['fk_auth_session_user'], account: ['fk_auth_account_user'],
  role_permissions: ['fk_role_permissions_role', 'fk_role_permissions_permission'],
  auth_user_roles: ['fk_auth_user_roles_role'],
  admin_user_permissions: ['fk_admin_user_permission_permission'],
  admin_user_modules: ['fk_admin_user_module_module'],
}

const expectedColumns: Record<string, string[]> = {
  users: ['id', 'username', 'email', 'password_hash', 'status', 'last_login_at', 'created_at', 'updated_at'],
  user_roles: ['user_id', 'role_id', 'assigned_at'],
  activity_logs: ['id', 'user_id', 'action', 'entity_type', 'entity_id', 'details', 'ip_address', 'created_at'],
  schema_migrations: ['version', 'checksum', 'applied_at'],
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
  permissions: ['id', 'permission_key', 'description'],
  role_permissions: ['role_id', 'permission_id'],
  modules: ['id', 'slug', 'name', 'description', 'is_enabled', 'sort_order', 'created_at'],
  services: ['id', 'slug', 'name', 'service_type', 'local_url', 'status', 'last_checked_at', 'created_at'],
  settings: ['setting_key', 'setting_value', 'is_sensitive', 'updated_at'],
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
        configuredDatabase: process.env.DB_NAME?.trim() || (process.env.VERCEL === '1' ? null : 'zy_local_db'),
        databaseName: null,
        ownerConfigured: Boolean(process.env.ZY_MASTER_ADMIN_EMAIL?.trim()),
        initialization: 'not_checked',
        checks: { server: 'not_checked', database: 'not_checked', query: 'not_checked', tables: 'not_checked', migrations: 'not_checked', initialization: 'not_checked' },
        tableCount: 0,
        tables: [],
        missingTables: [],
        missingColumns: {},
        migrations: { status: 'not_checked', count: null, applied: [], pending: [] },
        superAdminExists: null,
        checkedAt,
      })
    }
    return response({ status: 'error', database: 'query_failed', message: 'No se pudo validar la configuración.', checkedAt })
  }

  if (config.database !== 'zy_local_db') {
    return response({
      status: 'error',
      database: 'database_mismatch',
      message: 'ZY LOCAL está configurado exclusivamente para la base local zy_local_db. Corrige DB_NAME y reinicia Next.js.',
      configuredDatabase: config.database,
      databaseName: null,
      ownerConfigured: Boolean(process.env.ZY_MASTER_ADMIN_EMAIL?.trim()),
      initialization: 'not_checked',
      checks: { server: 'not_checked', database: 'mismatch', query: 'not_checked', tables: 'not_checked', migrations: 'not_checked', initialization: 'not_checked' },
      tableCount: 0,
      tables: [],
      missingTables: [],
      missingColumns: {},
      migrations: { status: 'not_checked', count: null, applied: [], pending: requiredMigrations },
      superAdminExists: null,
      checkedAt,
    })
  }

  if (process.env.VERCEL === '1' || !isLocalDatabaseHost(config.host)) {
    return response({
      status: 'error',
      database: 'local_database_unavailable',
      message: 'El diagnóstico solo permite MySQL en localhost desde Next.js local. Vercel y los hosts externos se bloquean sin intentar conexión; ejecuta la comprobación junto a XAMPP.',
      configuredDatabase: config.database,
      databaseName: null,
      ownerConfigured: Boolean(process.env.ZY_MASTER_ADMIN_EMAIL?.trim()),
      initialization: 'not_checked',
      checks: { server: 'not_checked', database: 'not_checked', query: 'not_checked', tables: 'not_checked', migrations: 'not_checked', initialization: 'not_checked' },
      tableCount: 0,
      tables: [],
      missingTables: [],
      missingColumns: {},
      migrations: { status: 'not_checked', count: null, applied: [], pending: [] },
      superAdminExists: null,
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
        configuredDatabase: config.database,
        databaseName: null,
        ownerConfigured: Boolean(process.env.ZY_MASTER_ADMIN_EMAIL?.trim()),
        initialization: 'not_checked',
        checks: { server: 'connected', database: 'missing', query: 'passed', tables: 'not_checked', migrations: 'not_checked', initialization: 'not_checked' },
        tableCount: 0,
        tables: [],
        missingTables: Object.keys(expectedColumns),
        missingColumns: {},
        migrations: { status: 'not_checked', count: null, applied: [], pending: requiredMigrations },
        superAdminExists: null,
        checkedAt,
      })
    }

    const pool = getDatabasePool()
    await pool.execute('SELECT 1')
    const [serverRows] = await pool.execute<(RowDataPacket & { database: string | null })[]>(
      'SELECT DATABASE() AS `database`',
    )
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
    const [indexRows] = await pool.execute<RowDataPacket[]>(
      'SELECT TABLE_NAME, INDEX_NAME FROM INFORMATION_SCHEMA.STATISTICS WHERE TABLE_SCHEMA = DATABASE()',
    )
    const indexesByTable = new Map<string, Set<string>>()
    for (const row of indexRows) {
      const table = String(row.TABLE_NAME)
      const indexes = indexesByTable.get(table) ?? new Set<string>()
      indexes.add(String(row.INDEX_NAME))
      indexesByTable.set(table, indexes)
    }
    const missingIndexes = Object.fromEntries(Object.entries(expectedIndexes)
      .map(([table, indexes]) => [table, indexes.filter((index) => !indexesByTable.get(table)?.has(index))])
      .filter(([, indexes]) => (indexes as string[]).length > 0))
    const [foreignKeyRows] = await pool.execute<RowDataPacket[]>(
      'SELECT TABLE_NAME, CONSTRAINT_NAME FROM INFORMATION_SCHEMA.TABLE_CONSTRAINTS WHERE CONSTRAINT_SCHEMA = DATABASE() AND CONSTRAINT_TYPE = ?',
      ['FOREIGN KEY'],
    )
    const foreignKeysByTable = new Map<string, Set<string>>()
    for (const row of foreignKeyRows) {
      const table = String(row.TABLE_NAME)
      const keys = foreignKeysByTable.get(table) ?? new Set<string>()
      keys.add(String(row.CONSTRAINT_NAME))
      foreignKeysByTable.set(table, keys)
    }
    const missingForeignKeys = Object.fromEntries(Object.entries(expectedForeignKeys)
      .map(([table, keys]) => [table, keys.filter((key) => !foreignKeysByTable.get(table)?.has(key))])
      .filter(([, keys]) => (keys as string[]).length > 0))
    const databaseName = String(serverRows[0]?.database ?? '') || null
    const databaseMatchesConfig = databaseName === config.database
    const tablesComplete = missingTables.length === 0 && Object.keys(missingColumns).length === 0
      && Object.keys(missingIndexes).length === 0 && Object.keys(missingForeignKeys).length === 0
    const migrationColumnsReady = ['version', 'checksum', 'applied_at'].every((column) => columnsByTable.get('schema_migrations')?.has(column))
    let appliedMigrations: string[] = []
    let migrationCount: number | null = null
    let migrationStatus = !tableNames.has('schema_migrations') ? 'table_missing' : 'incomplete'
    if (migrationColumnsReady) {
      const [migrationRows] = await pool.execute<(RowDataPacket & { version: string; checksum: string })[]>(
        'SELECT version, checksum FROM schema_migrations ORDER BY version',
      )
      appliedMigrations = migrationRows.map((row) => String(row.version))
      migrationCount = appliedMigrations.length
      const schemaSource = await readFile(join(process.cwd(), 'backend/database/schema.sql'), 'utf8')
      const baseline = schemaSource.split(';').map((statement) => statement.trim()).filter(Boolean)
        .filter((statement) => !/^(CREATE\s+DATABASE|USE)\b/i.test(statement)).join(';\n')
      const migrationDir = join(process.cwd(), 'database/migrations')
      const migrationSources = [
        ['001_core_schema', baseline],
        ...await Promise.all(requiredMigrations.filter((version) => version !== '001_core_schema').map(async (version) =>
          [version, await readFile(join(migrationDir, `${version}.sql`), 'utf8')] as const)),
      ]
      const checksumMismatch = migrationSources.some(([version, sql]) => {
        const row = migrationRows.find((candidate) => String(candidate.version) === version)
        return Boolean(row && String(row.checksum) !== createHash('sha256').update(sql).digest('hex'))
      })
      migrationStatus = checksumMismatch ? 'checksum_mismatch'
        : requiredMigrations.every((version) => appliedMigrations.includes(version)) ? 'current' : 'pending'
    }
    const pendingMigrations = requiredMigrations.filter((version) => !appliedMigrations.includes(version))

    let initialization = 'not_checked'
    let superAdminExists: boolean | null = null
    const bootstrapColumnsReady = ['auth_bootstrap', 'auth_user_roles', 'roles'].every((table) => tableNames.has(table))
      && ['singleton_id', 'initialized'].every((column) => columnsByTable.get('auth_bootstrap')?.has(column))
      && ['user_id', 'role_id'].every((column) => columnsByTable.get('auth_user_roles')?.has(column))
      && ['id', 'name'].every((column) => columnsByTable.get('roles')?.has(column))
    if (bootstrapColumnsReady) {
      const ownerEmail = process.env.ZY_MASTER_ADMIN_EMAIL?.trim().toLowerCase()
      const [bootstrapRows] = await pool.execute<(RowDataPacket & {
        initialized: number | boolean
        super_admin_exists: number | boolean
      })[]>(
        `SELECT auth_bootstrap.initialized,
          EXISTS(SELECT 1 FROM auth_user_roles
            INNER JOIN roles ON roles.id = auth_user_roles.role_id AND roles.name = 'SUPER_ADMIN'
            INNER JOIN \`user\` ON \`user\`.id = auth_user_roles.user_id
            WHERE LOWER(\`user\`.email) = ?) AS super_admin_exists
         FROM auth_bootstrap WHERE singleton_id = 1`,
        [ownerEmail ?? ''],
      )
      const [permissionRows] = await pool.execute<(RowDataPacket & { permission_key: string })[]>(
        `SELECT permissions.permission_key FROM roles
         INNER JOIN role_permissions ON role_permissions.role_id = roles.id
         INNER JOIN permissions ON permissions.id = role_permissions.permission_id
         WHERE roles.name = 'SUPER_ADMIN'`,
      )
      const grantedPermissions = new Set(permissionRows.map((row) => String(row.permission_key)))
      const ownerHasAllPermissions = requiredPermissions.every((permission) => grantedPermissions.has(permission))
      if (!bootstrapRows.length) {
        initialization = 'bootstrap_row_missing'
      } else {
        superAdminExists = Boolean(bootstrapRows[0].super_admin_exists) && ownerHasAllPermissions
        initialization = Boolean(bootstrapRows[0].initialized)
          ? (superAdminExists ? 'initialized' : 'inconsistent_no_super_admin')
          : (superAdminExists ? 'inconsistent_super_admin_exists' : 'pending_owner')
      }
    }

    const ownerConfigured = Boolean(process.env.ZY_MASTER_ADMIN_EMAIL?.trim())
    const ready = databaseMatchesConfig && tablesComplete && migrationStatus === 'current'
      && !initialization.startsWith('inconsistent') && initialization !== 'bootstrap_row_missing'
    const status = !ready ? 'error' : initialization === 'pending_owner' ? 'setup_required' : 'ok'
    const message = !databaseMatchesConfig
      ? 'La conexión seleccionó una base distinta de DB_NAME. Reinicia Next.js después de corregir la configuración local.'
      : !tablesComplete
        ? 'La conexión funciona, pero hay diferencias de estructura. No vuelvas a ejecutar migraciones completas; revisa las diferencias antes de aplicar cambios incrementales.'
        : migrationStatus !== 'current'
          ? migrationStatus === 'checksum_mismatch'
            ? 'Los checksums registrados no coinciden con los archivos SQL actuales; no se adoptaron ni ejecutaron migraciones.'
            : 'El esquema existe, pero faltan verificaciones de migración. No se ejecuta SQL histórico automáticamente.'
          : initialization === 'pending_owner'
            ? ownerConfigured
              ? 'La base está lista. Registra o inicia sesión con el correo propietario para inicializar SUPER_ADMIN.'
              : 'La base está lista, pero falta configurar ZY_MASTER_ADMIN_EMAIL antes de crear SUPER_ADMIN.'
            : initialization.startsWith('inconsistent') || initialization === 'bootstrap_row_missing'
              ? 'El estado de inicialización de SUPER_ADMIN es inconsistente; revisa las migraciones y los registros de autenticación.'
              : 'Conexión, esquema y estado de autenticación verificados.'

    return response({
      status,
      database: databaseMatchesConfig ? 'connected' : 'database_mismatch',
      message,
      configuredDatabase: config.database,
      databaseName,
      ownerConfigured,
      initialization,
      checks: {
        server: 'connected',
        database: databaseMatchesConfig ? 'exists' : 'mismatch',
        query: 'passed',
        tables: tablesComplete ? 'ready' : 'incomplete',
        migrations: migrationStatus,
        initialization,
      },
      tableCount: tableNames.size,
      tables: [...tableNames].sort(),
      missingTables,
      missingColumns,
      missingIndexes,
      missingForeignKeys,
      migrations: { status: migrationStatus, count: migrationCount, applied: appliedMigrations, pending: pendingMigrations },
      superAdminExists,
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
      configuredDatabase: config.database,
      databaseName: null,
      ownerConfigured: Boolean(process.env.ZY_MASTER_ADMIN_EMAIL?.trim()),
      initialization: 'not_checked',
      checks: { server: database === 'server_unreachable' ? 'unreachable' : 'failed', database: 'not_checked', query: 'failed', tables: 'not_checked', migrations: 'not_checked', initialization: 'not_checked' },
        tableCount: 0,
        tables: [],
        missingTables: [],
        missingColumns: {},
        migrations: { status: 'not_checked', count: null, applied: [], pending: [] },
      superAdminExists: null,
      checkedAt,
    })
  } finally {
    await probe?.end().catch(() => undefined)
  }
}
