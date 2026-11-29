import { readdir, readFile } from 'node:fs/promises'
import { createHash } from 'node:crypto'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createPool } from 'mysql2/promise'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const expectedColumns = {
  users: ['id', 'username', 'email', 'password_hash', 'status', 'last_login_at', 'created_at', 'updated_at'],
  user_roles: ['user_id', 'role_id', 'assigned_at'],
  activity_logs: ['id', 'user_id', 'action', 'entity_type', 'entity_id', 'details', 'ip_address', 'created_at'],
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
const requiredPermissions = [
  'admin.dashboard.read', 'admin.users.read', 'admin.users.manage', 'admin.administrators.manage',
  'admin.modules.read', 'admin.modules.manage', 'admin.settings.read', 'admin.settings.manage',
  'admin.services.read', 'admin.audit.read', 'admin.database.read', 'admin.applications.read',
  'admin.applications.manage', 'admin.backups.read',
]
const requiredLegacyPermissions = ['modules.read', 'services.read', 'services.manage', 'users.read', 'users.manage', 'settings.manage', 'activity.read', 'files.read', 'files.manage', 'apps.manage']
const requiredRoles = ['primary_admin', 'secondary_admin', 'guest', 'SUPER_ADMIN', 'ADMIN', 'USER']
const requiredModules = ['home', 'games', 'cinema', 'music', 'files', 'apps', 'web', 'library', 'network', 'control', 'backup']
const expectedIndexes = {
  users: ['PRIMARY', 'username', 'email', 'idx_users_status'],
  user_roles: ['PRIMARY'], activity_logs: ['PRIMARY', 'idx_activity_created', 'idx_activity_entity'],
  user: ['PRIMARY', 'email', 'username'],
  session: ['PRIMARY', 'token', 'idx_auth_session_user', 'idx_auth_session_expiry'],
  account: ['PRIMARY', 'uq_auth_account_provider', 'idx_auth_account_user'],
  verification: ['PRIMARY', 'idx_auth_verification_identifier', 'idx_auth_verification_expiry'],
  roles: ['PRIMARY', 'name'], permissions: ['PRIMARY', 'permission_key'],
  modules: ['PRIMARY', 'slug', 'idx_modules_enabled_order'],
  services: ['PRIMARY', 'slug', 'idx_services_status'],
  settings: ['PRIMARY'], role_permissions: ['PRIMARY'], auth_bootstrap: ['PRIMARY'],
  auth_user_roles: ['PRIMARY', 'idx_auth_user_roles_role'],
  admin_user_controls: ['PRIMARY', 'idx_admin_user_status'],
  admin_user_permissions: ['PRIMARY', 'idx_admin_user_permission_id'],
  admin_user_modules: ['PRIMARY', 'idx_admin_user_module_id'],
  admin_audit_logs: ['PRIMARY', 'idx_admin_audit_created', 'idx_admin_audit_actor', 'idx_admin_audit_entity'],
  admin_applications: ['PRIMARY', 'uq_admin_applications_name', 'idx_admin_applications_status'],
}
const expectedForeignKeys = {
  user_roles: ['fk_user_roles_user', 'fk_user_roles_role'], activity_logs: ['fk_activity_user'],
  session: ['fk_auth_session_user'], account: ['fk_auth_account_user'],
  role_permissions: ['fk_role_permissions_role', 'fk_role_permissions_permission'],
  auth_user_roles: ['fk_auth_user_roles_role'],
  admin_user_permissions: ['fk_admin_user_permission_permission'],
  admin_user_modules: ['fk_admin_user_module_module'],
}

function loadConfig() {
  const missing = ['DB_HOST', 'DB_USER', 'DB_NAME'].filter((key) => !process.env[key]?.trim())
  if (!Object.prototype.hasOwnProperty.call(process.env, 'DB_PASSWORD')) missing.push('DB_PASSWORD')
  const portText = process.env.DB_PORT?.trim() || '3306'
  if (!/^\d+$/.test(portText) || Number(portText) < 1 || Number(portText) > 65535) missing.push('DB_PORT')
  if (missing.length) throw new Error(`Missing or invalid configuration: ${missing.join(', ')}`)
  if (process.env.DB_NAME.trim() !== 'zy_local_db') throw new Error('Refusing reconciliation: DB_NAME must be zy_local_db.')
  if (!/^(localhost|127(?:\.\d{1,3}){3}|::1|\[::1\])$/i.test(process.env.DB_HOST.trim())) {
    throw new Error('Refusing reconciliation: DB_HOST must point to this computer; remote databases are not supported.')
  }
  return { host: process.env.DB_HOST.trim(), port: Number(portText), user: process.env.DB_USER.trim(), password: process.env.DB_PASSWORD, database: process.env.DB_NAME.trim() }
}

function checksum(sql) { return createHash('sha256').update(sql).digest('hex') }

async function getMigrations() {
  const schema = await readFile(join(root, 'backend', 'database', 'schema.sql'), 'utf8')
  const baseline = schema.split(';').map((part) => part.trim()).filter(Boolean)
    .filter((part) => !/^(CREATE\s+DATABASE|USE)\b/i.test(part)).join(';\n')
  const dir = join(root, 'database', 'migrations')
  const files = (await readdir(dir)).filter((file) => /^\d+_[a-z0-9_-]+\.sql$/i.test(file)).sort()
  const migrations = [{ version: '001_core_schema', sql: baseline }]
  for (const file of files) {
    if (file === '001_core_schema.sql') continue
    migrations.push({ version: file.replace(/\.sql$/i, ''), sql: await readFile(join(dir, file), 'utf8') })
  }
  return migrations
}

async function main() {
  const config = loadConfig()
  const pool = createPool({ ...config, waitForConnections: true, connectionLimit: 2, connectTimeout: 5_000, charset: 'utf8mb4' })
  try {
    const [dbRows] = await pool.execute('SELECT SCHEMA_NAME FROM INFORMATION_SCHEMA.SCHEMATA WHERE SCHEMA_NAME = ?', [config.database])
    if (!dbRows.length) throw new Error(`Database ${config.database} does not exist; reconciliation will not create a database.`)

    const migrations = await getMigrations()
    const [tables] = await pool.execute('SELECT TABLE_NAME FROM INFORMATION_SCHEMA.TABLES WHERE TABLE_SCHEMA = ? AND TABLE_TYPE = ?', [config.database, 'BASE TABLE'])
    const tableNames = new Set(tables.map((row) => String(row.TABLE_NAME)))
    const [columnRows] = await pool.execute('SELECT TABLE_NAME, COLUMN_NAME FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_SCHEMA = ?', [config.database])
    const columns = new Map()
    for (const row of columnRows) {
      const values = columns.get(String(row.TABLE_NAME)) ?? new Set()
      values.add(String(row.COLUMN_NAME)); columns.set(String(row.TABLE_NAME), values)
    }
    const [indexRows] = await pool.execute('SELECT TABLE_NAME, INDEX_NAME FROM INFORMATION_SCHEMA.STATISTICS WHERE TABLE_SCHEMA = ?', [config.database])
    const indexes = new Map()
    for (const row of indexRows) {
      const values = indexes.get(String(row.TABLE_NAME)) ?? new Set()
      values.add(String(row.INDEX_NAME)); indexes.set(String(row.TABLE_NAME), values)
    }
    const [fkRows] = await pool.execute('SELECT TABLE_NAME, CONSTRAINT_NAME FROM INFORMATION_SCHEMA.TABLE_CONSTRAINTS WHERE CONSTRAINT_SCHEMA = ? AND CONSTRAINT_TYPE = ?', [config.database, 'FOREIGN KEY'])
    const foreignKeys = new Map()
    for (const row of fkRows) {
      const values = foreignKeys.get(String(row.TABLE_NAME)) ?? new Set()
      values.add(String(row.CONSTRAINT_NAME)); foreignKeys.set(String(row.TABLE_NAME), values)
    }
    const drift = []
    for (const [table, required] of Object.entries(expectedColumns)) {
      if (!tableNames.has(table)) { drift.push(`table missing: ${table}`); continue }
      for (const column of required) if (!columns.get(table)?.has(column)) drift.push(`column missing: ${table}.${column}`)
    }
    for (const [table, required] of Object.entries(expectedIndexes)) for (const index of required) {
      if (tableNames.has(table) && !indexes.get(table)?.has(index)) drift.push(`index missing: ${table}.${index}`)
    }
    for (const [table, required] of Object.entries(expectedForeignKeys)) for (const key of required) {
      if (tableNames.has(table) && !foreignKeys.get(table)?.has(key)) drift.push(`foreign key missing: ${table}.${key}`)
    }

    await pool.execute(`CREATE TABLE IF NOT EXISTS schema_migrations (
      version VARCHAR(120) NOT NULL PRIMARY KEY,
      checksum CHAR(64) NOT NULL,
      applied_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`)
    const [ledgerColumns] = await pool.execute('SELECT COLUMN_NAME FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_SCHEMA = ? AND TABLE_NAME = ?', [config.database, 'schema_migrations'])
    const ledgerColumnNames = new Set(ledgerColumns.map((row) => String(row.COLUMN_NAME)))
    const missingLedgerColumns = ['version', 'checksum', 'applied_at'].filter((column) => !ledgerColumnNames.has(column))
    if (missingLedgerColumns.length) {
      throw new Error(`schema_migrations exists but is incomplete (${missingLedgerColumns.join(', ')}). No existing table was altered; inspect and back up it before applying additive SQL.`)
    }

    const ownerEmail = process.env.ZY_MASTER_ADMIN_EMAIL?.trim().toLowerCase()
    const [ownerRows] = ownerEmail ? await pool.execute(
      `SELECT u.id FROM \`user\` u
       JOIN auth_user_roles ur ON ur.user_id = u.id
       JOIN roles r ON r.id = ur.role_id AND r.name = 'SUPER_ADMIN'
       WHERE LOWER(u.email) = ?`, [ownerEmail],
    ) : [ [] ]
    if (!ownerEmail || !ownerRows.length) drift.push('configured owner does not have the SUPER_ADMIN role')
    const [roleRows] = await pool.execute('SELECT name FROM roles')
    const roleNames = new Set(roleRows.map((row) => String(row.name)))
    for (const role of requiredRoles) if (!roleNames.has(role)) drift.push(`required role missing: ${role}`)
    const [allPermissionRows] = await pool.execute('SELECT permission_key FROM permissions')
    const permissionKeys = new Set(allPermissionRows.map((row) => String(row.permission_key)))
    for (const permission of [...requiredLegacyPermissions, ...requiredPermissions]) {
      if (!permissionKeys.has(permission)) drift.push(`required permission missing: ${permission}`)
    }
    const [permissionRows] = await pool.execute(
      `SELECT r.name AS role_name, p.permission_key FROM roles r
       JOIN role_permissions rp ON rp.role_id = r.id
       JOIN permissions p ON p.id = rp.permission_id
       WHERE r.name IN ('SUPER_ADMIN', 'primary_admin', 'secondary_admin', 'USER', 'guest')`,
    )
    const grantsByRole = new Map()
    for (const row of permissionRows) {
      const role = String(row.role_name)
      const grants = grantsByRole.get(role) ?? new Set()
      grants.add(String(row.permission_key)); grantsByRole.set(role, grants)
    }
    for (const permission of requiredPermissions) {
      if (!grantsByRole.get('SUPER_ADMIN')?.has(permission)) drift.push(`SUPER_ADMIN permission missing: ${permission}`)
    }
    const legacyRolePermissions = {
      primary_admin: requiredLegacyPermissions,
      secondary_admin: ['modules.read', 'services.read', 'services.manage', 'activity.read', 'files.read', 'files.manage', 'apps.manage'],
      USER: ['modules.read', 'files.read'],
      guest: ['modules.read'],
    }
    for (const [role, permissions] of Object.entries(legacyRolePermissions)) {
      for (const permission of permissions) if (!grantsByRole.get(role)?.has(permission)) drift.push(`${role} permission missing: ${permission}`)
    }
    const [moduleRows] = await pool.execute('SELECT slug, name FROM modules')
    const moduleNames = new Map(moduleRows.map((row) => [String(row.slug), String(row.name)]))
    const expectedModuleNames = ['ZY HOME', 'ZY GAMES', 'ZY CINEMA', 'ZY MUSIC', 'ZY FILES', 'ZY APPS', 'ZY WEB', 'ZY LIBRARY', 'ZY NETWORK', 'ZY CONTROL', 'ZY BACKUP']
    for (const [index, slug] of requiredModules.entries()) {
      if (moduleNames.get(slug) !== expectedModuleNames[index]) drift.push(`module missing or not normalized: ${slug}`)
    }

    const [ledgerRows] = await pool.execute('SELECT version, checksum FROM schema_migrations')
    const byVersion = new Map(ledgerRows.map((row) => [String(row.version), String(row.checksum)]))
    for (const migration of migrations) {
      const actual = byVersion.get(migration.version)
      if (actual && actual !== checksum(migration.sql)) throw new Error(`Checksum mismatch for ${migration.version}; no ledger rows were changed.`)
    }

    if (drift.length) {
      console.error(`[db:migrate] Reconciliation stopped safely. No historical migration SQL was run and no migration was adopted. Drift:\n- ${[...new Set(drift)].join('\n- ')}`)
      process.exitCode = 2
      return
    }

    for (const migration of migrations) {
      if (byVersion.has(migration.version)) continue
      await pool.execute('INSERT INTO schema_migrations (version, checksum) VALUES (?, ?)', [migration.version, checksum(migration.sql)])
      console.info(`[db:migrate] ${migration.version}: adopted after full structure and owner-permission verification`)
    }
    console.info(`[db:migrate] Verified ${tables.length} existing tables, required columns, indexes, foreign keys, owner role, and SUPER_ADMIN permissions. No schema or user data was altered.`)
  } finally {
    await pool.end()
  }
}

main().catch((error) => {
  const code = error && typeof error === 'object' && 'code' in error ? ` (${String(error.code)})` : ''
  console.error(`[db:migrate] Reconciliation failed${code}: ${error instanceof Error ? error.message : 'Unknown error.'}`)
  process.exitCode = 1
})
