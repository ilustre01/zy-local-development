import 'server-only'

import { mkdirSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { DatabaseSync, type SQLInputValue } from 'node:sqlite'
import type { PoolConnection, ResultSetHeader, RowDataPacket } from '@/lib/db-types'

const permissionKeys = [
  'admin.dashboard.read', 'admin.users.read', 'admin.users.manage',
  'admin.administrators.manage', 'admin.modules.read', 'admin.modules.manage',
  'admin.settings.read', 'admin.settings.manage', 'admin.services.read',
  'admin.audit.read', 'admin.database.read', 'admin.applications.read',
  'admin.applications.manage', 'admin.backups.read',
]
const moduleRows = [
  ['home', 'ZY HOME', 'Resumen de tu espacio digital'],
  ['games', 'ZY GAMES', 'Servidores y juegos LAN'],
  ['cinema', 'ZY CINEMA', 'Películas, series y vídeo'],
  ['music', 'ZY MUSIC', 'Biblioteca de audio'],
  ['files', 'ZY FILES', 'Archivos y carpetas privadas'],
  ['apps', 'ZY APPS', 'Aplicaciones de la red'],
  ['web', 'ZY WEB', 'Herramientas web locales'],
  ['library', 'ZY LIBRARY', 'Libros, guías y documentos'],
  ['network', 'ZY NETWORK', 'Dispositivos y conectividad'],
  ['control', 'ZY CONTROL', 'Administración del sistema'],
  ['backup', 'ZY BACKUP', 'Copias de seguridad'],
] as const

const schema = [
'CREATE TABLE IF NOT EXISTS "user" (id TEXT PRIMARY KEY, name TEXT NOT NULL, email TEXT NOT NULL COLLATE NOCASE UNIQUE, emailVerified INTEGER NOT NULL DEFAULT 0, image TEXT, createdAt TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP, updatedAt TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP, username TEXT UNIQUE, displayUsername TEXT)',
'CREATE TABLE IF NOT EXISTS "session" (id TEXT PRIMARY KEY, expiresAt TIMESTAMP NOT NULL, token TEXT NOT NULL UNIQUE, createdAt TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP, updatedAt TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP, ipAddress TEXT, userAgent TEXT, userId TEXT NOT NULL REFERENCES "user"(id) ON DELETE CASCADE)',
'CREATE INDEX IF NOT EXISTS idx_auth_session_user ON "session"(userId)',
'CREATE INDEX IF NOT EXISTS idx_auth_session_expiry ON "session"(expiresAt)',
'CREATE TABLE IF NOT EXISTS account (id TEXT PRIMARY KEY, accountId TEXT NOT NULL, providerId TEXT NOT NULL, userId TEXT NOT NULL REFERENCES "user"(id) ON DELETE CASCADE, accessToken TEXT, refreshToken TEXT, idToken TEXT, accessTokenExpiresAt TIMESTAMP, refreshTokenExpiresAt TIMESTAMP, scope TEXT, password TEXT, createdAt TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP, updatedAt TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP, UNIQUE(providerId, accountId))',
'CREATE INDEX IF NOT EXISTS idx_auth_account_user ON account(userId)',
'CREATE TABLE IF NOT EXISTS verification (id TEXT PRIMARY KEY, identifier TEXT NOT NULL, value TEXT NOT NULL, expiresAt TIMESTAMP NOT NULL, createdAt TIMESTAMP, updatedAt TIMESTAMP)',
'CREATE INDEX IF NOT EXISTS idx_auth_verification_identifier ON verification(identifier)',
'CREATE TABLE IF NOT EXISTS roles (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL UNIQUE, description TEXT, is_system INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP)',
'CREATE TABLE IF NOT EXISTS permissions (id INTEGER PRIMARY KEY AUTOINCREMENT, permission_key TEXT NOT NULL UNIQUE, description TEXT)',
'CREATE TABLE IF NOT EXISTS role_permissions (role_id INTEGER NOT NULL REFERENCES roles(id) ON DELETE CASCADE, permission_id INTEGER NOT NULL REFERENCES permissions(id) ON DELETE CASCADE, PRIMARY KEY(role_id, permission_id))',
'CREATE TABLE IF NOT EXISTS modules (id INTEGER PRIMARY KEY AUTOINCREMENT, slug TEXT NOT NULL UNIQUE, name TEXT NOT NULL, description TEXT, is_enabled INTEGER NOT NULL DEFAULT 1, sort_order INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP)',
`CREATE TABLE IF NOT EXISTS services (id INTEGER PRIMARY KEY AUTOINCREMENT, slug TEXT NOT NULL UNIQUE, name TEXT NOT NULL, service_type TEXT NOT NULL, local_url TEXT, status TEXT NOT NULL DEFAULT 'not_configured', last_checked_at TEXT, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP)`,
'CREATE TABLE IF NOT EXISTS settings (setting_key TEXT PRIMARY KEY, setting_value TEXT, is_sensitive INTEGER NOT NULL DEFAULT 0, updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP)',
'CREATE TABLE IF NOT EXISTS auth_bootstrap (singleton_id INTEGER PRIMARY KEY CHECK(singleton_id = 1), initialized INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP)',
'CREATE TABLE IF NOT EXISTS auth_user_roles (user_id TEXT NOT NULL REFERENCES "user"(id) ON DELETE CASCADE, role_id INTEGER NOT NULL REFERENCES roles(id) ON DELETE RESTRICT, assigned_by TEXT, assigned_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP, PRIMARY KEY(user_id, role_id))',
'CREATE INDEX IF NOT EXISTS idx_auth_user_roles_role ON auth_user_roles(role_id)',
`CREATE TABLE IF NOT EXISTS admin_user_controls (user_id TEXT PRIMARY KEY REFERENCES "user"(id) ON DELETE CASCADE, status TEXT NOT NULL DEFAULT 'active' CHECK(status IN ('active', 'suspended')), updated_by TEXT, updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP)`,
'CREATE TABLE IF NOT EXISTS admin_user_permissions (user_id TEXT NOT NULL REFERENCES "user"(id) ON DELETE CASCADE, permission_id INTEGER NOT NULL REFERENCES permissions(id) ON DELETE CASCADE, granted_by TEXT, granted_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP, PRIMARY KEY(user_id, permission_id))',
'CREATE TABLE IF NOT EXISTS admin_user_modules (user_id TEXT NOT NULL REFERENCES "user"(id) ON DELETE CASCADE, module_id INTEGER NOT NULL REFERENCES modules(id) ON DELETE CASCADE, granted_by TEXT, granted_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP, PRIMARY KEY(user_id, module_id))',
`CREATE TABLE IF NOT EXISTS admin_audit_logs (id INTEGER PRIMARY KEY AUTOINCREMENT, actor_user_id TEXT, actor_email TEXT, action TEXT NOT NULL, entity_type TEXT, entity_id TEXT, result TEXT NOT NULL DEFAULT 'success', details TEXT, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP)`,
'CREATE INDEX IF NOT EXISTS idx_admin_audit_created ON admin_audit_logs(created_at)',
'CREATE INDEX IF NOT EXISTS idx_admin_audit_actor ON admin_audit_logs(actor_user_id)',
'CREATE INDEX IF NOT EXISTS idx_admin_audit_entity ON admin_audit_logs(entity_type, entity_id)',
`CREATE TABLE IF NOT EXISTS admin_applications (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL, app_type TEXT NOT NULL, url TEXT, status TEXT NOT NULL DEFAULT 'installed', created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP, updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP)`,
'CREATE TABLE IF NOT EXISTS workspace_items (id TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES "user"(id) ON DELETE CASCADE, module_slug TEXT NOT NULL REFERENCES modules(slug) ON DELETE CASCADE, kind TEXT NOT NULL, title TEXT NOT NULL, description TEXT, category TEXT, url TEXT, stored_name TEXT, original_name TEXT, mime_type TEXT, size_bytes INTEGER NOT NULL DEFAULT 0, is_favorite INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP, updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP)',
'CREATE INDEX IF NOT EXISTS idx_workspace_user_module ON workspace_items(user_id, module_slug, updated_at)',
'CREATE INDEX IF NOT EXISTS idx_workspace_user_favorites ON workspace_items(user_id, is_favorite, module_slug)',
'CREATE TABLE IF NOT EXISTS schema_migrations (version TEXT PRIMARY KEY, checksum TEXT NOT NULL, applied_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP)',
].join(';\n') + ';'

let database: DatabaseSync | null = null
let databasePath: string | null = null
let pool: LocalSqlitePool | null = null

function resolveDatabasePath(): string {
  const configured = process.env.ZY_LOCAL_DATA_DIR?.trim()
  // Next.js evaluates API modules in parallel during production builds. Give each build worker an isolated temporary SQLite file instead of racing over the desktop user's database path.
  const directory = configured
    ? resolve(configured)
    : process.env.NEXT_PHASE === 'phase-production-build'
      ? join(tmpdir(), 'zy-local-build-' + process.pid)
      : resolve(process.cwd(), '.zy-local-data')
  mkdirSync(directory, { recursive: true })
  return join(directory, 'zy-local.sqlite')
}

function configureDatabase(db: DatabaseSync) {
  db.exec('PRAGMA foreign_keys = ON')
  db.exec('PRAGMA busy_timeout = 5000')
}

function seedDatabase(db: DatabaseSync) {
  const role = db.prepare('INSERT OR IGNORE INTO roles (name, description, is_system) VALUES (?, ?, 1)')
  role.run('SUPER_ADMIN', 'Propietario principal de ZY LOCAL')
  role.run('ADMIN', 'Administrador con permisos delegados')
  role.run('USER', 'Usuario de ZY LOCAL')
  role.run('primary_admin', 'Rol administrativo heredado')
  role.run('secondary_admin', 'Rol administrativo delegado')
  role.run('guest', 'Acceso de invitado')

  const permission = db.prepare('INSERT OR IGNORE INTO permissions (permission_key, description) VALUES (?, ?)')
  for (const key of permissionKeys) permission.run(key, 'Permiso ' + key)

  const owner = db.prepare("SELECT id FROM roles WHERE name = 'SUPER_ADMIN'").get() as { id: number }
  const admin = db.prepare("SELECT id FROM roles WHERE name = 'ADMIN'").get() as { id: number }
  const grant = db.prepare('INSERT OR IGNORE INTO role_permissions (role_id, permission_id) SELECT ?, id FROM permissions WHERE permission_key = ?')
  for (const key of permissionKeys) {
    grant.run(owner.id, key)
    if (key !== 'admin.administrators.manage') grant.run(admin.id, key)
  }

  const insertModule = db.prepare('INSERT OR IGNORE INTO modules (slug, name, description, is_enabled, sort_order) VALUES (?, ?, ?, 1, ?)')
  moduleRows.forEach(([slug, name, description], index) => insertModule.run(slug, name, description, index))

  db.prepare('INSERT OR IGNORE INTO auth_bootstrap (singleton_id, initialized) VALUES (1, 0)').run()
  db.prepare("INSERT OR IGNORE INTO schema_migrations (version, checksum) VALUES ('001_local_embedded_sqlite', 'embedded-sqlite-v1')").run()
  db.prepare("INSERT OR IGNORE INTO schema_migrations (version, checksum) VALUES ('002_personal_workspace_items', 'workspace-items-v1')").run()

  const insertSetting = db.prepare('INSERT OR IGNORE INTO settings (setting_key, setting_value, is_sensitive) VALUES (?, ?, 0)')
  for (const [key, value] of [
    ['platform.name', 'ZY LOCAL'],
    ['platform.locale', 'es'],
    ['platform.theme', 'dark'],
    ['platform.access_mode', 'local-only'],
  ]) insertSetting.run(key, value)
}

export function getSQLiteDatabase(): DatabaseSync {
  if (database) return database
  databasePath = resolveDatabasePath()
  const db = new DatabaseSync(databasePath)
  configureDatabase(db)
  db.exec('PRAGMA journal_mode = WAL')
  db.exec('PRAGMA synchronous = FULL')
  db.exec(schema)
  seedDatabase(db)
  database = db
  return db
}

export function getDatabaseFilePath(): string {
  if (!databasePath) databasePath = resolveDatabasePath()
  return databasePath
}

function normalizeSql(sql: string): string {
  let value = sql.replace(/\s+FOR UPDATE\b/gi, '')
    .replace(/\bINSERT\s+IGNORE\s+INTO\b/gi, 'INSERT OR IGNORE INTO')
  if (/ON DUPLICATE KEY UPDATE/i.test(value)) {
    const table = value.match(/INSERT(?:\s+OR\s+IGNORE)?\s+INTO\s+["']?([a-z_]+)/i)?.[1]?.toLowerCase()
    const conflict = table === 'settings' ? 'setting_key' : table === 'admin_user_controls' ? 'user_id' : null
    if (conflict) {
      value = value.replace(/ON DUPLICATE KEY UPDATE/i, 'ON CONFLICT(' + conflict + ') DO UPDATE SET')
      value = value.replace(/\bVALUES\(([a-z_]+)\)/gi, 'excluded.$1')
    }
  }
  return value
}

function runStatement<T>(db: DatabaseSync, sql: string, values: unknown[] = []): [T, ResultSetHeader] {
  const normalized = normalizeSql(sql)
  const statement = db.prepare(normalized)
  const parameters = values as SQLInputValue[]
  if (/^\s*(SELECT|WITH|PRAGMA|EXPLAIN)\b/i.test(normalized)) {
    const rows = statement.all(...parameters) as RowDataPacket[]
    return [rows as T, { affectedRows: rows.length, insertId: 0, changes: rows.length, lastInsertRowid: 0 }]
  }
  const info = statement.run(...parameters)
  const changes = Number(info.changes)
  const insertId = Number(info.lastInsertRowid)
  const result = { affectedRows: changes, insertId, changes, lastInsertRowid: insertId }
  return [result as T, result]
}

class LocalSqliteConnection implements PoolConnection {
  private released = false
  constructor(private readonly db: DatabaseSync) {}

  async execute<T = any>(sql: string, values: unknown[] = []): Promise<[T, ResultSetHeader]> {
    if (this.released) throw new Error('SQLite connection already released.')
    return runStatement<T>(this.db, sql, values)
  }
  async beginTransaction() {
    if (this.released) throw new Error('SQLite connection already released.')
    this.db.exec('BEGIN IMMEDIATE')
  }
  async commit() {
    if (this.released) throw new Error('SQLite connection already released.')
    this.db.exec('COMMIT')
  }
  async rollback() {
    if (this.released) return
    try { this.db.exec('ROLLBACK') } catch { /* No active transaction. */ }
  }
  release() {
    if (this.released) return
    try { this.db.exec('ROLLBACK') } catch { /* No active transaction. */ }
    this.db.close()
    this.released = true
  }
}

class LocalSqlitePool {
  async execute<T = any>(sql: string, values: unknown[] = []): Promise<[T, ResultSetHeader]> {
    return runStatement<T>(getSQLiteDatabase(), sql, values)
  }
  async getConnection(): Promise<PoolConnection> {
    getSQLiteDatabase()
    const db = new DatabaseSync(getDatabaseFilePath())
    configureDatabase(db)
    return new LocalSqliteConnection(db)
  }
}

export function getDatabasePool(): LocalSqlitePool {
  if (!pool) pool = new LocalSqlitePool()
  return pool
}

export function getLocalDatabaseDiagnostics() {
  const db = getSQLiteDatabase()
  const integrity = db.prepare('PRAGMA quick_check').get() as { quick_check?: string } | undefined
  const pageCount = db.prepare('PRAGMA page_count').get() as { page_count?: number } | undefined
  const pageSize = db.prepare('PRAGMA page_size').get() as { page_size?: number } | undefined
  const users = db.prepare('SELECT COUNT(*) AS total FROM "user"').get() as { total: number }
  const owners = db.prepare("SELECT COUNT(*) AS total FROM auth_user_roles ur JOIN roles r ON r.id = ur.role_id WHERE r.name = 'SUPER_ADMIN'").get() as { total: number }
  return {
    database: 'SQLite',
    status: integrity?.quick_check === 'ok' ? 'connected' : 'integrity_warning',
    file: getDatabaseFilePath(),
    sizeBytes: Number(pageCount?.page_count ?? 0) * Number(pageSize?.page_size ?? 0),
    userCount: Number(users.total),
    superAdminExists: Number(owners.total) > 0,
    integrity: integrity?.quick_check ?? 'unknown',
  }
}
