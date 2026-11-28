import type { RowDataPacket } from 'mysql2/promise'
import { NextResponse } from 'next/server'
import { getDatabasePool, isLocalDatabaseHost } from '@/lib/db'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

function json(body: Record<string, unknown>, status = 200) {
  return NextResponse.json(body, { status, headers: { 'Cache-Control': 'no-store' } })
}

export async function GET(request: Request) {
  const checkedAt = new Date().toISOString()
  const configuredHost = process.env.DB_HOST?.trim() || (process.env.VERCEL === '1' ? '' : 'localhost')
  if (process.env.VERCEL === '1' && isLocalDatabaseHost(configuredHost)) {
    return json({
      status: 'error',
      database: 'local_database_unavailable',
      message: 'La base XAMPP local solo puede consultarse desde el PC donde se ejecuta Next.js. El runtime de Vercel no accede al loopback de tu PC; no se abrieron puertos ni se crearon túneles.',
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
    let migrationCount: number | null = null
    try {
      const [migrationRows] = await pool.execute<(RowDataPacket & { total: number })[]>(
        'SELECT COUNT(*) AS total FROM schema_migrations',
      )
      migrationCount = Number(migrationRows[0]?.total ?? 0)
    } catch {
      migrationCount = null
    }

    return json({
      status: migrationCount === null ? 'schema_incomplete' : 'ok',
      database: 'connected',
      checks: {
        server: 'connected',
        query: 'passed',
        database: 'selected',
        migrations: migrationCount === null ? 'table_missing' : 'available',
      },
      engine: serverRows[0]?.engine ?? 'unknown',
      version: serverRows[0]?.version ?? 'unknown',
      databaseName: serverRows[0]?.database ?? null,
      tableCount: tableRows.length,
      tables: tableRows.map((row) => row.table_name),
      migrations: migrationCount,
      checkedAt,
    })
  } catch {
    return json({
      status: 'error',
      database: 'unavailable',
      message: 'No se pudo consultar MariaDB/MySQL desde el proceso local de Next.js. Verifica XAMPP, DB_HOST, DB_PORT y los permisos de la cuenta.',
      checks: { server: 'unavailable', query: 'failed', database: 'not_checked', migrations: 'not_checked' },
      checkedAt,
    }, 503)
  }
}
