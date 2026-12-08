import { rm } from 'node:fs/promises'
import { join, dirname } from 'node:path'
import { getDatabasePool } from '@/lib/db'
import { authorizeWorkspaceRequest, parseWorkspaceText, validateWorkspaceUrl, getWorkspaceFileDirectory } from '@/lib/workspace'
import { NextResponse } from 'next/server'
import { requireSameOrigin } from '@/lib/admin-api'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

type RouteContext = { params: Promise<{ module: string; itemId: string }> }

export async function PATCH(request: Request, context: RouteContext) {
  const originError = requireSameOrigin(request)
  if (originError) return originError
  const { module, itemId } = await context.params
  const authorization = await authorizeWorkspaceRequest(request, module)
  if (authorization.response || !authorization.user) return authorization.response
  if (!/^[0-9a-f-]{36}$/i.test(itemId)) return NextResponse.json({ error: 'Elemento no válido.' }, { status: 400 })

  const body: unknown = await request.json().catch(() => null)
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    return NextResponse.json({ error: 'La solicitud no es válida.' }, { status: 400 })
  }
  const input = body as Record<string, unknown>
  const updates: string[] = []
  const values: unknown[] = []

  if (typeof input.title === 'string') {
    const title = parseWorkspaceText(input.title, 160)
    if (!title) return NextResponse.json({ error: 'El título no puede quedar vacío.' }, { status: 400 })
    updates.push('title = ?')
    values.push(title)
  }
  if (typeof input.description === 'string' || input.description === null) {
    updates.push('description = ?')
    values.push(parseWorkspaceText(input.description, 2000) || null)
  }
  if (typeof input.category === 'string' || input.category === null) {
    updates.push('category = ?')
    values.push(parseWorkspaceText(input.category, 80) || null)
  }
  if ('url' in input) {
    const url = validateWorkspaceUrl(input.url)
    if (url === undefined) return NextResponse.json({ error: 'El enlace debe ser HTTP o HTTPS.' }, { status: 400 })
    updates.push('url = ?')
    values.push(url)
  }
  if (typeof input.isFavorite === 'boolean') {
    updates.push('is_favorite = ?')
    values.push(input.isFavorite ? 1 : 0)
  }
  if (!updates.length) return NextResponse.json({ error: 'No hay cambios válidos.' }, { status: 400 })

  updates.push('updated_at = CURRENT_TIMESTAMP')
  values.push(itemId, authorization.user.id, module)
  try {
    const [result] = await getDatabasePool().execute(
      'UPDATE workspace_items SET ' + updates.join(', ') + ' WHERE id = ? AND user_id = ? AND module_slug = ?',
      values,
    )
    if (result.affectedRows !== 1) return NextResponse.json({ error: 'No se encontró el elemento.' }, { status: 404 })
    return NextResponse.json({ data: { id: itemId }, message: 'Cambios guardados.' }, { headers: { 'Cache-Control': 'no-store' } })
  } catch {
    return NextResponse.json({ error: 'No se pudieron guardar los cambios.' }, { status: 503 })
  }
}

export async function DELETE(request: Request, context: RouteContext) {
  const originError = requireSameOrigin(request)
  if (originError) return originError
  const { module, itemId } = await context.params
  const authorization = await authorizeWorkspaceRequest(request, module)
  if (authorization.response || !authorization.user) return authorization.response
  if (!/^[0-9a-f-]{36}$/i.test(itemId)) return NextResponse.json({ error: 'Elemento no válido.' }, { status: 400 })

  try {
    const [rows] = await getDatabasePool().execute<Array<{ stored_name: string | null }>>(
      'SELECT stored_name FROM workspace_items WHERE id = ? AND user_id = ? AND module_slug = ? LIMIT 1',
      [itemId, authorization.user.id, module],
    )
    if (!rows.length) return NextResponse.json({ error: 'No se encontró el elemento.' }, { status: 404 })
    await getDatabasePool().execute(
      'DELETE FROM workspace_items WHERE id = ? AND user_id = ? AND module_slug = ?',
      [itemId, authorization.user.id, module],
    )
    if (rows[0].stored_name && /^[0-9a-f-]{36}(?:\.[a-z0-9]{1,10})?$/i.test(rows[0].stored_name)) {
      await rm(join(getWorkspaceFileDirectory(), rows[0].stored_name), { force: true }).catch(() => undefined)
    }
    return NextResponse.json({ data: { id: itemId }, message: 'Elemento eliminado de tu biblioteca.' })
  } catch {
    return NextResponse.json({ error: 'No se pudo eliminar el elemento.' }, { status: 503 })
  }
}
