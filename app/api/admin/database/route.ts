import { NextResponse } from 'next/server'
import { requirePermission } from '@/lib/admin-api'
import { getLocalDatabaseDiagnostics, getSQLiteDatabase } from '@/lib/db'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

export async function GET(request: Request) {
  const authorization = await requirePermission(request, 'admin.database.read')
  if (authorization.response || !authorization.session) return authorization.response

  try {
    const diagnostic = getLocalDatabaseDiagnostics()
    const db = getSQLiteDatabase()
    const version = db.prepare('SELECT sqlite_version() AS version').get() as { version: string }
    const tables = db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name").all() as Array<{ name: string }>
    const migrations = db.prepare('SELECT version, applied_at FROM schema_migrations ORDER BY applied_at DESC, version DESC').all() as Array<{ version: string; applied_at: string }>
    const perTableSize = tables.map((table) => ({
      name: table.name,
      engine: 'SQLite',
      sizeBytes: null,
    }))
    return NextResponse.json({
      data: {
        status: diagnostic.status,
        engine: 'SQLite',
        version: version.version,
        database: 'zy-local.sqlite',
        tableCount: tables.length,
        sizeBytes: diagnostic.sizeBytes,
        migrationsTableExists: true,
        migrations,
        pendingMigrations: [],
        tables: perTableSize,
        integrity: diagnostic.integrity,
        users: diagnostic.userCount,
        superAdminExists: diagnostic.superAdminExists,
      },
    }, { headers: { 'Cache-Control': 'no-store' } })
  } catch {
    return NextResponse.json(
      { error: 'No se pudo consultar la base de datos SQLite local.' },
      { status: 503, headers: { 'Cache-Control': 'no-store' } },
    )
  }
}
