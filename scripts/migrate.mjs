import { readdir, readFile } from 'node:fs/promises'
import { createHash } from 'node:crypto'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createConnection, createPool } from 'mysql2/promise'
import { escapeId } from 'mysql2'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const expectedColumns = {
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

function loadConfig() {
  const missing = ['DB_HOST', 'DB_USER', 'DB_NAME'].filter((key) => !process.env[key]?.trim())
  if (!Object.prototype.hasOwnProperty.call(process.env, 'DB_PASSWORD')) missing.push('DB_PASSWORD')
  const portText = process.env.DB_PORT?.trim() || '3306'
  if (!/^\d+$/.test(portText) || Number(portText) < 1 || Number(portText) > 65535) missing.push('DB_PORT')
  if (missing.length) throw new Error(`Missing or invalid configuration: ${missing.join(', ')}`)
  if (process.env.DB_NAME.trim() !== 'zy_local_db') {
    throw new Error('Refusing migration: DB_NAME must be zy_local_db; no alternate database is modified.')
  }
  if (!/^(localhost|127(?:\\.\\d{1,3}){3}|::1|\\[::1\\])$/i.test(process.env.DB_HOST.trim())) {
    throw new Error('Refusing migration: DB_HOST must point to this computer; remote databases are not supported.')
  }

  return {
    host: process.env.DB_HOST.trim(),
    port: Number(portText),
    user: process.env.DB_USER.trim(),
    password: process.env.DB_PASSWORD,
    database: process.env.DB_NAME.trim(),
  }
}

function checksum(sql) {
  return createHash('sha256').update(sql).digest('hex')
}

async function main() {
  const config = loadConfig()
  const bootstrap = await createConnection({
    host: config.host,
    port: config.port,
    user: config.user,
    password: config.password,
    connectTimeout: 5_000,
    charset: 'utf8mb4',
  })
  try {
    await bootstrap.query(`CREATE DATABASE IF NOT EXISTS ${escapeId(config.database)} CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci`)
  } finally {
    await bootstrap.end()
  }

  const pool = createPool({
    ...config,
    waitForConnections: true,
    connectionLimit: 4,
    queueLimit: 0,
    connectTimeout: 5_000,
    charset: 'utf8mb4',
    multipleStatements: false,
  })

  try {
    const [inventoryRows] = await pool.execute(
      'SELECT TABLE_NAME FROM INFORMATION_SCHEMA.TABLES WHERE TABLE_SCHEMA = ? AND TABLE_TYPE = ? ORDER BY TABLE_NAME',
      [config.database, 'BASE TABLE'],
    )
    const existingTableNames = new Set(inventoryRows.map((row) => row.TABLE_NAME))
    console.info(`[db:migrate] Existing tables in ${config.database}: ${inventoryRows.length ? inventoryRows.map((row) => row.TABLE_NAME).join(', ') : '(none)'}`)
    const [preflightColumns] = await pool.execute(
      'SELECT TABLE_NAME, COLUMN_NAME FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_SCHEMA = ?',
      [config.database],
    )
    const preflightColumnMap = new Map()
    for (const row of preflightColumns) {
      const columns = preflightColumnMap.get(row.TABLE_NAME) ?? new Set()
      columns.add(row.COLUMN_NAME)
      preflightColumnMap.set(row.TABLE_NAME, columns)
    }
    const incompatibleExistingTables = Object.entries(expectedColumns).flatMap(([table, columns]) =>
      existingTableNames.has(table)
        ? columns.filter((column) => !preflightColumnMap.get(table)?.has(column)).map((column) => `${table}.${column}`)
        : [],
    )
    if (incompatibleExistingTables.length) {
      throw new Error(`Preflight stopped before migration: existing tables have incompatible columns (${incompatibleExistingTables.join(', ')}). Back up and inspect these tables; no automatic ALTER or data conversion is attempted.`)
    }
    const toCreate = Object.keys(expectedColumns).filter((table) => !existingTableNames.has(table))
    console.info(`[db:migrate] Tables expected to be provisioned by the migration sequence: ${toCreate.join(', ') || '(none)'}`)
    console.info('[db:migrate] Preflight complete. Migrations use CREATE TABLE IF NOT EXISTS and INSERT IGNORE; no DROP, TRUNCATE, or row deletion is performed.')

    await pool.execute(`CREATE TABLE IF NOT EXISTS schema_migrations (
      version VARCHAR(120) NOT NULL PRIMARY KEY,
      checksum CHAR(64) NOT NULL,
      applied_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`)

    const schemaPath = join(root, 'backend', 'database', 'schema.sql')
    const schemaSource = await readFile(schemaPath, 'utf8')
    const baseline = schemaSource
      .split(';')
      .map((statement) => statement.trim())
      .filter(Boolean)
      .filter((statement) => !/^(CREATE\s+DATABASE|USE)\b/i.test(statement))
      .join(';\n')
    const futureDir = join(root, 'database', 'migrations')
    const futureFiles = (await readdir(futureDir).catch(() => []))
      .filter((file) => /^\d+_[a-z0-9_-]+\.sql$/i.test(file))
      .sort((left, right) => left.localeCompare(right))
    const migrations = [{ version: '001_core_schema', sql: baseline }]

    for (const file of futureFiles) {
      const version = file.replace(/\.sql$/i, '')
      if (version === '001_core_schema') continue
      migrations.push({ version, sql: await readFile(join(futureDir, file), 'utf8') })
    }

    for (const migration of migrations) {
      const digest = checksum(migration.sql)
      const [appliedRows] = await pool.execute(
        'SELECT checksum FROM schema_migrations WHERE version = ?',
        [migration.version],
      )
      if (appliedRows.length > 0) {
        if (appliedRows[0].checksum !== digest) {
          throw new Error(`Applied migration ${migration.version} has changed; add a new migration instead.`)
        }
        console.info(`[db:migrate] ${migration.version}: already applied`)
        continue
      }

      const statements = migration.sql.split(';').map((statement) => statement.trim()).filter(Boolean)
      for (const statement of statements) await pool.query(statement)
      await pool.execute('INSERT INTO schema_migrations (version, checksum) VALUES (?, ?)', [migration.version, digest])
      console.info(`[db:migrate] ${migration.version}: applied`)
    }

    const [columnRows] = await pool.execute(
      'SELECT TABLE_NAME, COLUMN_NAME FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_SCHEMA = ?',
      [config.database],
    )
    const existingColumns = new Map()
    for (const row of columnRows) {
      const columns = existingColumns.get(row.TABLE_NAME) ?? new Set()
      columns.add(row.COLUMN_NAME)
      existingColumns.set(row.TABLE_NAME, columns)
    }
    const missing = Object.entries(expectedColumns).flatMap(([table, columns]) =>
      columns.filter((column) => !existingColumns.get(table)?.has(column)).map((column) => `${table}.${column}`),
    )
    if (missing.length) throw new Error(`Schema check failed; missing columns: ${missing.join(', ')}`)
    console.info('[db:migrate] Schema tables and required columns verified. No existing rows were deleted.')
  } finally {
    await pool.end()
  }
}

main().catch((error) => {
  const code = error && typeof error === 'object' && 'code' in error ? ` (${String(error.code)})` : ''
  const message = error instanceof Error ? error.message : 'Unknown migration error.'
  console.error(`[db:migrate] Failed${code}: ${message}`)
  process.exitCode = 1
})
