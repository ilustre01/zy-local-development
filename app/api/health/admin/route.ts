import { NextResponse } from 'next/server'
import { requirePermission } from '@/lib/admin-api'
import { getLocalDatabaseDiagnostics, getSQLiteDatabase } from '@/lib/db'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

export async function GET(request: Request) {
  const authorization = await requirePermission(request, 'admin.database.read')
  if (authorization.response || !authorization.session) return authorization.response

  try {
    const database = getLocalDatabaseDiagnostics()
    const db = getSQLiteDatabase()
    const tables = db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name").all() as Array<{ name: string }>
    return NextResponse.json({
      status: database.status,
      engine: 'SQLite',
      databaseName: 'zy-local.sqlite',
      sizeBytes: database.sizeBytes,
      tableCount: tables.length,
      tables: tables.map((table) => table.name),
      integrity: database.integrity,
      users: database.userCount,
      superAdminExists: database.superAdminExists,
      checkedAt: new Date().toISOString(),
    }, { headers: { 'Cache-Control': 'no-store' } })
  } catch {
    return NextResponse.json(
      { error: 'No se pudo consultar la base de datos local.' },
      { status: 503, headers: { 'Cache-Control': 'no-store' } },
    )
  }
}
