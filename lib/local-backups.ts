import 'server-only'

import { createHash, randomBytes } from 'node:crypto'
import { createReadStream, type Dirent } from 'node:fs'
import { mkdir, readFile, readdir, rename, rm, stat, writeFile } from 'node:fs/promises'
import { basename, dirname, join } from 'node:path'
import { backup, DatabaseSync } from 'node:sqlite'
import { getDatabaseFilePath, getSQLiteDatabase } from '@/lib/db'

const BACKUP_FILE_PATTERN = /^zy-local-backup-\d{13}-[a-f0-9]{12}\.sqlite$/
const BACKUP_FORMAT = 'zy-local-sqlite-backup-v1'
const REQUIRED_TABLES = [
  'user', 'session', 'account', 'verification', 'roles', 'permissions',
  'role_permissions', 'modules', 'services', 'settings', 'auth_bootstrap',
  'auth_user_roles', 'admin_user_controls', 'admin_user_permissions',
  'admin_user_modules', 'admin_audit_logs', 'admin_applications', 'workspace_items', 'schema_migrations',
]

type BackupManifest = {
  format: string
  fileName: string
  createdAt: string
  sizeBytes: number
  sha256: string
  integrity: 'ok'
  integrityCheckedAt: string
  tableCount: number
}

function getBackupDirectory() {
  return join(dirname(getDatabaseFilePath()), 'backups')
}

function isBackupFileName(value: string) {
  return BACKUP_FILE_PATTERN.test(value) && !value.includes('/') && !value.includes(String.fromCharCode(92))
}

async function hashFile(filePath: string) {
  const hash = createHash('sha256')
  for await (const chunk of createReadStream(filePath)) {
    hash.update(chunk)
  }
  return hash.digest('hex')
}

function inspectSQLiteFile(filePath: string) {
  const db = new DatabaseSync(filePath, { readOnly: true, timeout: 5000 })
  try {
    const integrityResult = db.prepare('PRAGMA quick_check').get() as { quick_check?: string } | undefined
    const tables = db.prepare(
      "SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name",
    ).all() as Array<{ name: string }>
    const tableNames = new Set(tables.map((table) => table.name))
    const missingTables = REQUIRED_TABLES.filter((table) => !tableNames.has(table))
    return {
      integrity: integrityResult?.quick_check === 'ok' ? 'ok' as const : 'failed' as const,
      tableCount: tables.length,
      missingTables,
    }
  } finally {
    db.close()
  }
}

async function readManifest(filePath: string): Promise<BackupManifest | null> {
  try {
    const content = await readFile(filePath + '.json', 'utf8')
    const value: unknown = JSON.parse(content)
    if (!value || typeof value !== 'object') return null
    const manifest = value as Partial<BackupManifest>
    if (
      manifest.format !== BACKUP_FORMAT ||
      manifest.fileName !== basename(filePath) ||
      typeof manifest.createdAt !== 'string' ||
      typeof manifest.sha256 !== 'string' ||
      !/^[a-f0-9]{64}$/.test(manifest.sha256) ||
      manifest.integrity !== 'ok'
    ) return null
    return manifest as BackupManifest
  } catch {
    return null
  }
}

export async function listLocalSQLiteBackups() {
  const directory = getBackupDirectory()
  let entries: Dirent[]
  try {
    entries = await readdir(directory, { withFileTypes: true })
  } catch (error) {
    if (error && typeof error === 'object' && 'code' in error && error.code === 'ENOENT') {
      return { directory: 'data/backups', backups: [] }
    }
    throw error
  }

  const backups = []
  for (const entry of entries) {
    if (!entry.isFile() || !isBackupFileName(entry.name)) continue
    const filePath = join(directory, entry.name)
    const fileStats = await stat(filePath)
    const manifest = await readManifest(filePath)
    backups.push({
      fileName: entry.name,
      createdAt: manifest?.createdAt ?? fileStats.mtime.toISOString(),
      sizeBytes: fileStats.size,
      sha256: manifest?.sha256 ?? null,
      integrity: manifest?.integrity ?? 'needs_verification',
      integrityCheckedAt: manifest?.integrityCheckedAt ?? null,
    })
  }

  backups.sort((left, right) => right.createdAt.localeCompare(left.createdAt))
  return { directory: 'data/backups', backups }
}

export async function createLocalSQLiteBackup() {
  const directory = getBackupDirectory()
  await mkdir(directory, { recursive: true })

  const createdAt = new Date().toISOString()
  const fileName = 'zy-local-backup-' + Date.now() + '-' + randomBytes(6).toString('hex') + '.sqlite'
  const destination = join(directory, fileName)
  const temporaryFile = destination + '.partial'
  const temporaryManifest = destination + '.json.partial'
  const manifestFile = destination + '.json'
  let databaseMoved = false
  let manifestMoved = false

  try {
    await backup(getSQLiteDatabase(), temporaryFile, { rate: 100 })
    const inspected = inspectSQLiteFile(temporaryFile)
    if (inspected.integrity !== 'ok' || inspected.missingTables.length > 0) {
      throw new Error('La copia recién creada no superó la comprobación de integridad y esquema.')
    }

    const fileStats = await stat(temporaryFile)
    const sha256 = await hashFile(temporaryFile)
    const manifest: BackupManifest = {
      format: BACKUP_FORMAT,
      fileName,
      createdAt,
      sizeBytes: fileStats.size,
      sha256,
      integrity: 'ok',
      integrityCheckedAt: new Date().toISOString(),
      tableCount: inspected.tableCount,
    }

    await rename(temporaryFile, destination)
    databaseMoved = true
    await writeFile(temporaryManifest, JSON.stringify(manifest, null, 2), { encoding: 'utf8', flag: 'wx', mode: 0o600 })
    await rename(temporaryManifest, manifestFile)
    manifestMoved = true

    return {
      fileName,
      createdAt,
      sizeBytes: fileStats.size,
      sha256,
      integrity: 'ok',
      integrityCheckedAt: manifest.integrityCheckedAt,
      tableCount: inspected.tableCount,
    }
  } catch (error) {
    await rm(temporaryFile, { force: true }).catch(() => undefined)
    await rm(temporaryManifest, { force: true }).catch(() => undefined)
    if (databaseMoved && !manifestMoved) {
      await rm(destination, { force: true }).catch(() => undefined)
    }
    throw error
  }
}

export async function verifyLocalSQLiteBackup(fileName: string) {
  if (!isBackupFileName(fileName)) return null

  const filePath = join(getBackupDirectory(), fileName)
  let fileStats
  try {
    fileStats = await stat(filePath)
  } catch (error) {
    if (error && typeof error === 'object' && 'code' in error && error.code === 'ENOENT') return null
    throw error
  }
  if (!fileStats.isFile() || fileStats.size <= 0) {
    return { fileName, verified: false, integrity: 'failed', hashMatches: false, missingTables: REQUIRED_TABLES }
  }

  const manifest = await readManifest(filePath)
  if (!manifest) {
    return { fileName, verified: false, integrity: 'metadata_missing', hashMatches: false, missingTables: [] }
  }

  let inspection: ReturnType<typeof inspectSQLiteFile>
  try {
    inspection = inspectSQLiteFile(filePath)
  } catch {
    return { fileName, verified: false, integrity: 'failed', hashMatches: false, missingTables: [] }
  }

  const sha256 = await hashFile(filePath)
  const hashMatches = sha256 === manifest.sha256
  const verified = inspection.integrity === 'ok' && inspection.missingTables.length === 0 && hashMatches
  return {
    fileName,
    verified,
    integrity: inspection.integrity,
    hashMatches,
    sha256,
    expectedSha256: manifest.sha256,
    missingTables: inspection.missingTables,
    tableCount: inspection.tableCount,
    sizeBytes: fileStats.size,
    createdAt: manifest.createdAt,
    verifiedAt: new Date().toISOString(),
  }
}
