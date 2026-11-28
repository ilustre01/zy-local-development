import type { RowDataPacket } from 'mysql2/promise'
import { adminJson, requirePermission, safeErrorResponse } from '@/lib/admin-api'
import { getDatabasePool } from '@/lib/db'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

export async function GET(request: Request) {
  const authorization = await requirePermission(request, 'admin.backups.read')
  if (authorization.response || !authorization.session) return authorization.response

  try {
    const [rows] = await getDatabasePool().execute<(RowDataPacket & { table_name: string })[]>(
      `SELECT TABLE_NAME AS table_name FROM INFORMATION_SCHEMA.TABLES
       WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME IN ('backup_runs', 'backups')`,
    )
    return adminJson({
      data: {
        status: rows.length ? 'storage_schema_available' : 'not_configured',
        historyAvailable: rows.length > 0,
        message: rows.length
          ? 'Se detectó una tabla de respaldos; las operaciones permanecen de solo lectura.'
          : 'No hay un proveedor de almacenamiento ni un agente de respaldo configurado. No se ejecutan copias simuladas.',
      },
    })
  } catch (error) {
    return safeErrorResponse(error)
  }
}
