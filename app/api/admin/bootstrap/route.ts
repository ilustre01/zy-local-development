import { auth } from '@/lib/auth'
import { adminJson, requireSameOrigin } from '@/lib/admin-api'
import { isSuperAdmin } from '@/lib/authz'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

export async function POST(request: Request) {
  const originError = requireSameOrigin(request)
  if (originError) return originError

  try {
    const session = await auth.api.getSession({ headers: request.headers })
    if (!session?.user) return adminJson({ error: 'Autenticación requerida.' }, 401)
    if (!(await isSuperAdmin(session.user.id))) {
      return adminJson({ error: 'La primera cuenta local ya realiza la inicialización de SUPER_ADMIN. Esta cuenta no tiene ese rol.' }, 403)
    }
    return adminJson({ data: { role: 'SUPER_ADMIN', initialized: true } })
  } catch {
    return adminJson({ error: 'No se pudo validar el estado de inicialización local.' }, 503)
  }
}
