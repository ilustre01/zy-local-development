import { randomUUID } from 'node:crypto'
import type { RowDataPacket } from '@/lib/db-types'
import {
  authorizeWorkspaceRequest, isWorkspaceModule, parseWorkspaceText,
  storeWorkspaceFile, validateWorkspaceUrl, workspaceKind,
  MAX_WORKSPACE_UPLOAD_BYTES, type WorkspaceItem,
} from '@/lib/workspace'
import { getDatabasePool } from '@/lib/db'
import { NextResponse } from 'next/server'
import { requireSameOrigin } from '@/lib/admin-api'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

type RouteContext = { params: Promise<{ module: string }> }

export async function GET(request: Request, context: RouteContext) {
  const { module } = await context.params
  const authorization = await authorizeWorkspaceRequest(request, module)
  if (authorization.response || !authorization.user) return authorization.response

  try {
    const url = new URL(request.url)
    const query = parseWorkspaceText(url.searchParams.get('q') ?? '', 100)
    const category = parseWorkspaceText(url.searchParams.get('category') ?? '', 80)
    const favoritesOnly = url.searchParams.get('favorites') === '1'
    const clauses = ['user_id = ?', 'module_slug = ?']
    const values: unknown[] = [authorization.user.id, module]
    if (query) {
      clauses.push('(title LIKE ? OR description LIKE ? OR original_name LIKE ?)')
      values.push('%' + query + '%', '%' + query + '%', '%' + query + '%')
    }
    if (category) {
      clauses.push('category = ?')
      values.push(category)
    }
    if (favoritesOnly) clauses.push('is_favorite = 1')

    const sql = 'SELECT id, module_slug, kind, title, description, category, url, original_name, mime_type, size_bytes, is_favorite, created_at, updated_at FROM workspace_items WHERE ' + clauses.join(' AND ') + ' ORDER BY is_favorite DESC, updated_at DESC LIMIT 500'
    const [items] = await getDatabasePool().execute<(RowDataPacket & WorkspaceItem)[]>(sql, values)
    const categories = [...new Set(items.map((item) => item.category).filter((value): value is string => Boolean(value)))].sort()
    return NextResponse.json({ data: items, categories, total: items.length }, { headers: { 'Cache-Control': 'no-store' } })
  } catch {
    return NextResponse.json({ error: 'No se pudo consultar la biblioteca local.' }, { status: 503 })
  }
}

export async function POST(request: Request, context: RouteContext) {
  const originError = requireSameOrigin(request)
  if (originError) return originError
  const { module } = await context.params
  const authorization = await authorizeWorkspaceRequest(request, module)
  if (authorization.response || !authorization.user) return authorization.response
  if (!isWorkspaceModule(module)) return NextResponse.json({ error: 'Módulo inválido.' }, { status: 404 })

  let title = ''
  let description = ''
  let category = ''
  let url: string | null | undefined = null
  let file: File | null = null

  try {
    const rawLength = Number(request.headers.get('content-length') ?? 0)
    if (Number.isFinite(rawLength) && rawLength > MAX_WORKSPACE_UPLOAD_BYTES + 1024 * 1024) {
      return NextResponse.json({ error: 'La solicitud supera el límite de 256 MB por archivo.' }, { status: 413 })
    }
    const contentType = request.headers.get('content-type') ?? ''
    if (contentType.includes('multipart/form-data')) {
      const form = await request.formData()
      title = parseWorkspaceText(form.get('title'), 160)
      description = parseWorkspaceText(form.get('description'), 2000)
      category = parseWorkspaceText(form.get('category'), 80)
      url = validateWorkspaceUrl(form.get('url'))
      const formFile = form.get('file')
      if (formFile instanceof File && formFile.size > 0) file = formFile
    } else {
      const body: unknown = await request.json().catch(() => null)
      if (!body || typeof body !== 'object' || Array.isArray(body)) {
        return NextResponse.json({ error: 'El contenido enviado no es válido.' }, { status: 400 })
      }
      const input = body as Record<string, unknown>
      title = parseWorkspaceText(input.title, 160)
      description = parseWorkspaceText(input.description, 2000)
      category = parseWorkspaceText(input.category, 80)
      url = validateWorkspaceUrl(input.url)
    }
    if (!title && file) title = file.name.replace(/\.[^.]+$/, '').slice(0, 160)
    if (!title) return NextResponse.json({ error: 'El título es obligatorio.' }, { status: 400 })
    if (url === undefined) return NextResponse.json({ error: 'El enlace debe ser una URL HTTP o HTTPS válida, sin credenciales.' }, { status: 400 })
    if (file && !['files', 'library', 'music', 'cinema'].includes(module)) {
      return NextResponse.json({ error: 'Este módulo admite enlaces y registros, pero no archivos adjuntos.' }, { status: 400 })
    }
    if (file && file.size > MAX_WORKSPACE_UPLOAD_BYTES) {
      return NextResponse.json({ error: 'El archivo supera el límite de 256 MB.' }, { status: 413 })
    }
    if (file && module === 'music' && !file.type.startsWith('audio/')) {
      return NextResponse.json({ error: 'ZY MUSIC solo admite archivos de audio.' }, { status: 415 })
    }
    if (file && module === 'cinema' && !file.type.startsWith('video/')) {
      return NextResponse.json({ error: 'ZY CINEMA solo admite archivos de vídeo.' }, { status: 415 })
    }

    let stored: Awaited<ReturnType<typeof storeWorkspaceFile>> | null = null
    if (file) {
      const [usage] = await getDatabasePool().execute<Array<{ size_bytes: number }>>(
        'SELECT COALESCE(SUM(size_bytes), 0) AS size_bytes FROM workspace_items WHERE user_id = ?',
        [authorization.user.id],
      )
      const currentUsage = Number(usage[0]?.size_bytes ?? 0)
      const userStorageLimit = 10 * 1024 * 1024 * 1024
      if (!Number.isFinite(currentUsage) || currentUsage + file.size > userStorageLimit) {
        return NextResponse.json({ error: 'Has alcanzado el límite de almacenamiento personal de 10 GB.' }, { status: 413 })
      }
      stored = await storeWorkspaceFile(file)
    }
    const id = randomUUID()
    const kind = workspaceKind(module, Boolean(stored), Boolean(url))
    try {
      await getDatabasePool().execute(
        'INSERT INTO workspace_items (id, user_id, module_slug, kind, title, description, category, url, stored_name, original_name, mime_type, size_bytes) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
        [
          id, authorization.user.id, module, kind, title, description || null, category || null, url ?? null,
          stored?.storedName ?? null, stored?.originalName ?? null, stored?.mimeType ?? null, stored?.sizeBytes ?? 0,
        ],
      )
    } catch (error) {
      await stored?.cleanup()
      throw error
    }

    return NextResponse.json({
      data: { id, module_slug: module, kind, title, description: description || null, category: category || null, url: url ?? null, original_name: stored?.originalName ?? null, mime_type: stored?.mimeType ?? null, size_bytes: stored?.sizeBytes ?? 0, is_favorite: 0 },
      message: file ? 'Archivo guardado en el almacenamiento privado de ZY LOCAL.' : 'Elemento guardado en tu espacio privado.',
    }, { status: 201, headers: { 'Cache-Control': 'no-store' } })
  } catch (error) {
    const message = error instanceof Error ? error.message : 'No se pudo guardar el elemento.'
    return NextResponse.json({ error: message }, { status: 400 })
  }
}
