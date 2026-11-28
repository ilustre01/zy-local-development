import type { RowDataPacket } from 'mysql2/promise'
import { adminJson, requirePermission, safeErrorResponse } from '@/lib/admin-api'
import { getDatabasePool } from '@/lib/db'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

export async function GET(request: Request) {
  const authorization = await requirePermission(request, 'admin.database.read')
  if (authorization.response || !authorization.session) return authorization.response

  try {
    const pool = getDatabasePool()
    const [statusRows] = await pool.execute<(RowDataPacket & {
      engine: string | null
      version: string
      database: string
    })[]>(
      'SELECT VERSION() AS version, DATABASE() AS `database`, @@default_storage_engine AS engine',
    )
    const [tableRows] = await pool.execute<(RowDataPacket & {
      table_name: string
      engine: string | null
      data_bytes: number | string | null
      index_bytes: number | string | null
    })[]>(
      `SELECT TABLE_NAME AS table_name, ENGINE AS engine,
        COALESCE(DATA_LENGTH, 0) AS data_bytes, COALESCE(INDEX_LENGTH, 0) AS index_bytes
       FROM INFORMATION_SCHEMA.TABLES WHERE TABLE_SCHEMA = DATABASE() AND TABLE_TYPE = 'BASE TABLE'
       ORDER BY TABLE_NAME`,
    )
    const [migrationRows] = await pool.execute<(RowDataPacket & {
      version: string
      applied_at: Date
    })[]>('SELECT version, applied_at FROM schema_migrations ORDER BY applied_at DESC, version DESC')
    return adminJson({
      data: {
        status: 'connected',
        engine: statusRows[0]?.engine ?? 'unknown',
        version: statusRows[0]?.version ?? 'unknown',
        database: statusRows[0]?.database ?? null,
        tableCount: tableRows.length,
        sizeBytes: tableRows.reduce((total, table) => total + Number(table.data_bytes ?? 0) + Number(table.index_bytes ?? 0), 0),
        tables: tableRows.map((table) => ({
          name: table.table_name,
          engine: table.engine,
          sizeBytes: Number(table.data_bytes ?? 0) + Number(table.index_bytes ?? 0),
        })),
        migrations: migrationRows,
      },
    })
  } catch (error) {
    return safeErrorResponse(error)
  }
}
