import { getLocalDatabaseDiagnostics, getDatabasePool } from '@/lib/db'
import { createLocalSQLiteBackup, listLocalSQLiteBackups, verifyLocalSQLiteBackup } from '@/lib/local-backups'
import {
  adminJson,
  requirePermission,
  requireSameOrigin,
  requireSuperAdmin,
  safeErrorResponse,
} from '@/lib/admin-api'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

export async function GET(request: Request) {
  const authorization = await requirePermission(request, 'admin.backups.read')
  if (authorization.response || !authorization.session) return authorization.response

  try {
    const database = getLocalDatabaseDiagnostics()
    const listing = await listLocalSQLiteBackups()
    const totalSizeBytes = listing.backups.reduce((total, item) => total + item.sizeBytes, 0)
    return adminJson({
      data: {
        status: listing.backups.length > 0 ? 'ready' : 'empty',
        database: 'SQLite',
        message: 'Las copias manuales se guardan en la carpeta privada data/backups. La programación automática y la restauración asistida todavía no están habilitadas.',
        directory: listing.directory,
        databaseSizeBytes: database.sizeBytes,
        integrity: database.integrity,
        count: listing.backups.length,
        totalSizeBytes,
        backups: listing.backups,
        userDataPreservedOnUninstall: true,
      },
    })
  } catch (error) {
    return safeErrorResponse(error)
  }
}

export async function POST(request: Request) {
  const authorization = await requireSuperAdmin(request)
  if (authorization.response || !authorization.session) return authorization.response

  const originError = requireSameOrigin(request)
  if (originError) return originError

  try {
    const body: unknown = await request.json().catch(() => null)
    if (!body || typeof body !== 'object' || Array.isArray(body)) {
      return adminJson({ error: 'El cuerpo de la solicitud no es válido.' }, 400)
    }

    const action = (body as Record<string, unknown>).action
    if (action === 'create') {
      const created = await createLocalSQLiteBackup()
      await getDatabasePool().execute(
        "INSERT INTO admin_audit_logs (actor_user_id, actor_email, action, entity_type, entity_id, result, details) VALUES (?, ?, 'backup.create', 'backup', ?, 'success', ?)",
        [
          authorization.session.user.id,
          authorization.session.user.email ?? null,
          created.fileName,
          JSON.stringify({ sizeBytes: created.sizeBytes, sha256: created.sha256, integrity: created.integrity }),
        ],
      )
      return adminJson({
        data: created,
        message: 'Copia creada y comprobada correctamente. Guarda también una copia externa si quieres protegerte frente a un fallo del disco.',
      }, 201)
    }

    if (action === 'verify') {
      const fileName = (body as Record<string, unknown>).fileName
      if (typeof fileName !== 'string') return adminJson({ error: 'Selecciona una copia válida para verificar.' }, 400)
      const result = await verifyLocalSQLiteBackup(fileName)
      if (!result) return adminJson({ error: 'La copia seleccionada no existe o su nombre no es válido.' }, 404)
      await getDatabasePool().execute(
        "INSERT INTO admin_audit_logs (actor_user_id, actor_email, action, entity_type, entity_id, result, details) VALUES (?, ?, 'backup.verify', 'backup', ?, ?, ?)",
        [
          authorization.session.user.id,
          authorization.session.user.email ?? null,
          fileName,
          result.verified ? 'success' : 'failure',
          JSON.stringify({ integrity: result.integrity, hashMatches: result.hashMatches, missingTables: result.missingTables }),
        ],
      )
      return adminJson({
        data: result,
        message: result.verified ? 'La copia superó las comprobaciones de integridad, estructura y SHA-256.' : 'La copia no superó todas las comprobaciones. No la uses para recuperar datos.',
      }, result.verified ? 200 : 422)
    }

    return adminJson({ error: 'Acción de respaldo no reconocida.' }, 400)
  } catch (error) {
    return safeErrorResponse(error)
  }
}
