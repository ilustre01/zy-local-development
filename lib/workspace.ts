import 'server-only'

import { randomUUID } from 'node:crypto'
import { mkdir, rm, writeFile } from 'node:fs/promises'
import { NextResponse } from 'next/server'
import { dirname, extname, join } from 'node:path'
import { auth } from '@/lib/auth'
import { getDatabaseFilePath, getDatabasePool } from '@/lib/db'

export const workspaceModules = [
  'games', 'cinema', 'music', 'files', 'apps', 'web', 'library', 'network',
] as const

export type WorkspaceModule = (typeof workspaceModules)[number]

export type WorkspaceItem = {
  id: string
  module_slug: WorkspaceModule
  kind: string
  title: string
  description: string | null
  category: string | null
  url: string | null
  original_name: string | null
  mime_type: string | null
  size_bytes: number
  is_favorite: number | boolean
  created_at: string
  updated_at: string
}

export const MAX_WORKSPACE_UPLOAD_BYTES = 256 * 1024 * 1024

const blockedExtensions = new Set([
  '.exe', '.msi', '.msp', '.com', '.scr', '.bat', '.cmd', '.ps1', '.psm1',
  '.vbs', '.vbe', '.js', '.jse', '.wsf', '.wsh', '.hta', '.dll', '.sys',
  '.reg', '.lnk', '.jar', '.sh', '.appx', '.msix', '.apk', '.dmg',
])

export function isWorkspaceModule(value: string): value is WorkspaceModule {
  return (workspaceModules as readonly string[]).includes(value)
}

export async function authorizeWorkspaceRequest(request: Request, moduleSlug: string) {
  if (!isWorkspaceModule(moduleSlug)) {
    return { response: NextResponse.json({ error: 'El módulo solicitado no existe.' }, { status: 404 }) }
  }

  try {
    const session = await auth.api.getSession({ headers: request.headers })
    if (!session?.user) {
      return { response: NextResponse.json({ error: 'Inicia sesión para acceder a tu espacio privado.' }, { status: 401 }) }
    }

    const [modules] = await getDatabasePool().execute<Array<{ is_enabled: number | boolean }>>(
      'SELECT is_enabled FROM modules WHERE slug = ? LIMIT 1',
      [moduleSlug],
    )
    if (!modules.length) {
      return { response: NextResponse.json({ error: 'El módulo no está disponible.' }, { status: 404 }) }
    }
    if (!modules[0].is_enabled) {
      return { response: NextResponse.json({ error: 'Este módulo está desactivado por la administración.' }, { status: 403 }) }
    }

    const [controls] = await getDatabasePool().execute<Array<{ status: string }>>(
      'SELECT status FROM admin_user_controls WHERE user_id = ? LIMIT 1',
      [session.user.id],
    )
    if (controls[0]?.status === 'suspended') {
      return { response: NextResponse.json({ error: 'La cuenta está suspendida.' }, { status: 403 }) }
    }

    return { user: { id: session.user.id, email: session.user.email ?? null, name: session.user.name ?? null } }
  } catch {
    return { response: NextResponse.json({ error: 'No se pudo validar la sesión local.' }, { status: 503 }) }
  }
}

export function parseWorkspaceText(value: unknown, maximum: number) {
  if (typeof value !== 'string') return ''
  return value.trim().replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '').slice(0, maximum)
}

export function validateWorkspaceUrl(value: unknown): string | null | undefined {
  if (value === null || value === undefined || value === '') return null
  if (typeof value !== 'string' || value.length > 2048) return undefined
  try {
    const url = new URL(value)
    if (!['http:', 'https:'].includes(url.protocol)) return undefined
    if (url.username || url.password) return undefined
    return url.toString()
  } catch {
    return undefined
  }
}

export function workspaceKind(moduleSlug: WorkspaceModule, hasFile: boolean, hasUrl: boolean) {
  if (hasFile) return moduleSlug === 'music' ? 'audio' : moduleSlug === 'cinema' ? 'video' : 'file'
  if (hasUrl) {
    if (moduleSlug === 'games') return 'game'
    if (moduleSlug === 'apps') return 'app'
    if (moduleSlug === 'web') return 'link'
    if (moduleSlug === 'network') return 'device'
  }
  if (moduleSlug === 'library') return 'book'
  return 'entry'
}

export function getWorkspaceFileDirectory() {
  return join(dirname(getDatabaseFilePath()), 'workspace-files')
}

export async function storeWorkspaceFile(file: File) {
  if (!file || file.size <= 0) throw new Error('Selecciona un archivo que no esté vacío.')
  if (file.size > MAX_WORKSPACE_UPLOAD_BYTES) throw new Error('El archivo supera el límite de 256 MB.')
  const originalName = parseWorkspaceText(file.name, 180).replace(/[\\/]/g, '_') || 'archivo'
  const extension = extname(originalName).toLowerCase()
  if (blockedExtensions.has(extension)) throw new Error('Este tipo de archivo ejecutable o de script no se puede almacenar.')
  const safeExtension = /^\.[a-z0-9]{1,10}$/.test(extension) ? extension : ''
  const storedName = randomUUID() + safeExtension
  const directory = getWorkspaceFileDirectory()
  await mkdir(directory, { recursive: true, mode: 0o700 })
  const bytes = new Uint8Array(await file.arrayBuffer())
  const target = join(directory, storedName)
  await writeFile(target, bytes, { flag: 'wx', mode: 0o600 })
  return {
    storedName,
    originalName,
    mimeType: parseWorkspaceText(file.type, 120) || 'application/octet-stream',
    sizeBytes: file.size,
    cleanup: () => rm(target, { force: true }),
  }
}
