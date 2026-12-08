import { NextResponse } from 'next/server'
import { auth } from '@/lib/auth'
import { getDatabasePool } from '@/lib/db'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

export async function GET(request: Request) {
  try {
    const session = await auth.api.getSession({ headers: request.headers })
    if (!session?.user) return NextResponse.json({ error: 'Inicia sesión para consultar tu espacio.' }, { status: 401 })

    const [status] = await getDatabasePool().execute<Array<{ status: string }>>(
      'SELECT status FROM admin_user_controls WHERE user_id = ? LIMIT 1',
      [session.user.id],
    )
    if (status[0]?.status === 'suspended') return NextResponse.json({ error: 'La cuenta está suspendida.' }, { status: 403 })

    const [rows] = await getDatabasePool().execute<Array<{
      module_slug: string
      total: number
      favorites: number
      size_bytes: number
    }>>(
      'SELECT module_slug, COUNT(*) AS total, SUM(CASE WHEN is_favorite = 1 THEN 1 ELSE 0 END) AS favorites, COALESCE(SUM(size_bytes), 0) AS size_bytes FROM workspace_items WHERE user_id = ? GROUP BY module_slug',
      [session.user.id],
    )
    const [recent] = await getDatabasePool().execute<Array<{
      id: string
      module_slug: string
      kind: string
      title: string
      category: string | null
      url: string | null
      original_name: string | null
      created_at: string
    }>>(
      'SELECT id, module_slug, kind, title, category, url, original_name, created_at FROM workspace_items WHERE user_id = ? ORDER BY updated_at DESC LIMIT 8',
      [session.user.id],
    )
    const totals = rows.reduce((result, row) => {
      result.total += Number(row.total ?? 0)
      result.favorites += Number(row.favorites ?? 0)
      result.sizeBytes += Number(row.size_bytes ?? 0)
      result.modules[row.module_slug] = {
        total: Number(row.total ?? 0),
        favorites: Number(row.favorites ?? 0),
        sizeBytes: Number(row.size_bytes ?? 0),
      }
      return result
    }, {
      total: 0,
      favorites: 0,
      sizeBytes: 0,
      modules: {} as Record<string, { total: number; favorites: number; sizeBytes: number }>,
    })
    return NextResponse.json({ data: { ...totals, recent } }, { headers: { 'Cache-Control': 'no-store' } })
  } catch {
    return NextResponse.json({ error: 'No se pudieron consultar las estadísticas del espacio.' }, { status: 503 })
  }
}
