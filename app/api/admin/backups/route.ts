import { getLocalDatabaseDiagnostics } from '@/lib/db'
import { adminJson, requirePermission } from '@/lib/admin-api'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

export async function GET(request: Request) {
  const authorization = await requirePermission(request, 'admin.backups.read')
  if (authorization.response) return authorization.response

  const database = getLocalDatabaseDiagnostics()
  return adminJson({
    data: {
      status: 'not_configured',
      database: 'SQLite',
      message: 'La base de datos local está activa. La programación y restauración de copias todavía no está habilitada en esta versión; no se muestran respaldos ficticios.',
      databaseSizeBytes: database.sizeBytes,
      integrity: database.integrity,
      userDataPreservedOnUninstall: true,
    },
  })
}
