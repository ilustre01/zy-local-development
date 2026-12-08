import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { NextResponse } from 'next/server'
import { getDatabasePool } from '@/lib/db'
import { authorizeWorkspaceRequest, getWorkspaceFileDirectory } from '@/lib/workspace'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

type RouteContext = { params: Promise<{ module: string; itemId: string }> }

export async function GET(request: Request, context: RouteContext) {
  const { module, itemId } = await context.params
  const authorization = await authorizeWorkspaceRequest(request, module)
  if (authorization.response || !authorization.user) return authorization.response
  if (!/^[0-9a-f-]{36}$/i.test(itemId)) return NextResponse.json({ error: 'Archivo no válido.' }, { status: 400 })

  try {
    const [rows] = await getDatabasePool().execute<Array<{
      stored_name: string | null
      original_name: string | null
      mime_type: string | null
    }>>(
      'SELECT stored_name, original_name, mime_type FROM workspace_items WHERE id = ? AND user_id = ? AND module_slug = ? LIMIT 1',
      [itemId, authorization.user.id, module],
    )
    const item = rows[0]
    if (!item?.stored_name || !/^[0-9a-f-]{36}(?:\.[a-z0-9]{1,10})?$/i.test(item.stored_name)) {
      return NextResponse.json({ error: 'No se encontró el archivo solicitado.' }, { status: 404 })
    }

    const content = await readFile(join(getWorkspaceFileDirectory(), item.stored_name))
    const name = (item.original_name || 'archivo').replace(/[\r\n"]/g, '_').slice(0, 180)
    const encodedName = encodeURIComponent(name).replace(/['()*]/g, (character) => '%' + character.charCodeAt(0).toString(16).toUpperCase())
    const mime = item.mime_type || 'application/octet-stream'
    const inlineMimeTypes = new Set([
      'audio/mpeg', 'audio/mp4', 'audio/ogg', 'audio/wav', 'audio/webm', 'audio/aac', 'audio/flac',
      'video/mp4', 'video/webm', 'video/ogg', 'video/quicktime',
      'application/pdf', 'image/png', 'image/jpeg', 'image/gif', 'image/webp', 'image/avif',
    ])
    const inline = inlineMimeTypes.has(mime.toLowerCase())
    const asciiName = name.replace(/[^\x20-\x7E]/g, '_').replace(/\\/g, '_') || 'archivo'
    return new Response(new Uint8Array(content), {
      headers: {
        'Content-Type': mime,
        'Content-Length': String(content.byteLength),
        'Content-Disposition': (inline ? 'inline' : 'attachment') + '; filename="' + asciiName + '"; filename*=UTF-8\'\'' + encodedName,
        'X-Content-Type-Options': 'nosniff',
        'Cache-Control': 'private, no-store',
      },
    })
  } catch {
    return NextResponse.json({ error: 'No se pudo leer el archivo privado.' }, { status: 404 })
  }
}
