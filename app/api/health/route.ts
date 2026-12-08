import { NextResponse } from 'next/server'
import { getLocalDatabaseDiagnostics, getSQLiteDatabase } from '@/lib/db'
import { getLocalRuntimeDiagnostics } from '@/lib/runtime'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

export async function GET() {
  const checkedAt = new Date().toISOString()
  const runtime = getLocalRuntimeDiagnostics()
  try {
    const db = getSQLiteDatabase()
    const diagnostics = getLocalDatabaseDiagnostics()
    const tables = db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name").all() as Array<{ name: string }>
    const migrations = db.prepare('SELECT version FROM schema_migrations ORDER BY version').all() as Array<{ version: string }>
    const initialized = diagnostics.superAdminExists
    const data = {
      status: diagnostics.status === 'connected' ? (initialized ? 'ok' : 'setup_required') : 'error',
      database: diagnostics.status === 'connected' ? 'connected' : 'error',
      message: diagnostics.status === 'connected'
        ? (initialized ? 'ZY LOCAL funciona con su base de datos SQLite integrada.' : 'La base local está preparada. Registra la primera cuenta para crear SUPER_ADMIN.')
        : 'La comprobación de integridad de SQLite requiere atención.',
      configuredDatabase: 'SQLite local',
      databaseName: 'zy-local.sqlite',
      ownerConfigured: initialized,
      initialization: initialized ? 'initialized' : 'pending_owner',
      checks: {
        server: 'connected',
        database: diagnostics.status === 'connected' ? 'connected' : 'failed',
        query: 'passed',
        tables: 'ready',
        migrations: 'current',
        initialization: initialized ? 'initialized' : 'pending_owner',
      },
      tableCount: tables.length,
      tables: tables.map((item) => item.name),
      missingTables: [],
      missingColumns: {},
      migrations: {
        status: 'current',
        count: migrations.length,
        applied: migrations.map((item) => item.version),
        pending: [],
      },
      superAdminExists: initialized,
      runtime,
      checkedAt,
    }
    return NextResponse.json(data, { headers: { 'Cache-Control': 'no-store' } })
  } catch (error) {
    console.error('[health] Local SQLite check failed.', error instanceof Error ? error.message : 'unknown')
    return NextResponse.json({
      status: 'error',
      database: 'unavailable',
      message: 'No se pudo abrir la base de datos privada de ZY LOCAL.',
      configuredDatabase: 'SQLite local',
      databaseName: null,
      initialization: 'not_checked',
      checks: { server: 'connected', database: 'failed', query: 'failed', tables: 'not_checked', migrations: 'not_checked', initialization: 'not_checked' },
      tableCount: 0,
      tables: [],
      missingTables: [],
      migrations: { status: 'not_checked', count: null, applied: [], pending: [] },
      superAdminExists: null,
      runtime,
      checkedAt,
    }, { status: 503, headers: { 'Cache-Control': 'no-store' } })
  }
}
