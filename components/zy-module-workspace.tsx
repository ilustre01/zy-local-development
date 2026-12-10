'use client'

import { useState } from 'react'
import useSWR from 'swr'
import {
  ArrowDownToLine, ArrowUpRight, AudioLines, Check, FilePlus2, FileText,
  Heart, Link2, LoaderCircle, Pencil, Plus, Search, Trash2, X,
} from 'lucide-react'

type WorkspaceItem = {
  id: string
  module_slug: string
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
type ResponseData = { data: WorkspaceItem[]; categories: string[]; total: number }

const configs: Record<string, {
  title: string
  description: string
  noun: string
  acceptsFile: boolean
  acceptsUrl: boolean
  fileLabel: string
  hint: string
}> = {
  games: {
    title: 'ZY GAMES',
    description: 'Directorio privado de juegos, servidores y accesos de tu red.',
    noun: 'servidor o juego',
    acceptsFile: false,
    acceptsUrl: true,
    fileLabel: '',
    hint: 'Guarda el enlace web o la dirección del servidor del juego.',
  },
  cinema: {
    title: 'ZY CINEMA',
    description: 'Biblioteca de vídeo personal. Sube vídeos y reprodúcelos desde el navegador.',
    noun: 'vídeo',
    acceptsFile: true,
    acceptsUrl: false,
    fileLabel: 'Vídeo (máx. 256 MB)',
    hint: 'La reproducción depende del formato y de los códecs compatibles con el navegador.',
  },
  music: {
    title: 'ZY MUSIC',
    description: 'Colección de audio personal con reproducción en el navegador.',
    noun: 'audio',
    acceptsFile: true,
    acceptsUrl: false,
    fileLabel: 'Audio (máx. 256 MB)',
    hint: 'Los formatos compatibles dependen del navegador.',
  },
  files: {
    title: 'ZY FILES',
    description: 'Almacén privado por cuenta. Los archivos nunca se publican como enlaces abiertos.',
    noun: 'archivo',
    acceptsFile: true,
    acceptsUrl: false,
    fileLabel: 'Archivo (máx. 256 MB)',
    hint: 'Los archivos se almacenan dentro del directorio privado de datos de ZY LOCAL.',
  },
  apps: {
    title: 'ZY APPS',
    description: 'Catálogo personal de aplicaciones y accesos web de tu entorno local.',
    noun: 'aplicación',
    acceptsFile: false,
    acceptsUrl: true,
    fileLabel: '',
    hint: 'Registra la dirección de la aplicación para abrirla en otra pestaña.',
  },
  web: {
    title: 'ZY WEB',
    description: 'Tus herramientas y páginas web frecuentes en un solo lugar.',
    noun: 'enlace',
    acceptsFile: false,
    acceptsUrl: true,
    fileLabel: '',
    hint: 'Solo se almacenan enlaces HTTP o HTTPS. ZY LOCAL no los ejecuta en el servidor.',
  },
  library: {
    title: 'ZY LIBRARY',
    description: 'Biblioteca privada de documentos y recursos de consulta.',
    noun: 'documento',
    acceptsFile: true,
    acceptsUrl: true,
    fileLabel: 'Documento (máx. 256 MB)',
    hint: 'Puedes adjuntar un documento o guardar un enlace de referencia.',
  },
  network: {
    title: 'ZY NETWORK',
    description: 'Inventario manual de equipos de tu red. No se muestran como conectados sin una comprobación real.',
    noun: 'dispositivo',
    acceptsFile: false,
    acceptsUrl: true,
    fileLabel: '',
    hint: 'Añade la URL HTTP/HTTPS del panel del equipo, por ejemplo http://192.168.1.10.',
  },
}

async function requestJson<T>(url: string, init?: RequestInit): Promise<T> {
  const response = await fetch(url, {
    ...init,
    credentials: 'same-origin',
    cache: 'no-store',
  })
  const body = await response.json().catch(() => null)
  if (!response.ok) throw new Error(body?.error || 'No se pudo completar la operación.')
  return body as T
}

function formatSize(bytes: number) {
  if (!bytes) return '—'
  const units = ['B', 'KB', 'MB', 'GB']
  const index = Math.min(Math.floor(Math.log(bytes) / Math.log(1024)), units.length - 1)
  return (bytes / Math.pow(1024, index)).toFixed(index ? 1 : 0) + ' ' + units[index]
}

function kindLabel(kind: string) {
  const labels: Record<string, string> = {
    audio: 'Audio',
    video: 'Vídeo',
    file: 'Archivo',
    game: 'Juego / servidor',
    app: 'Aplicación',
    link: 'Enlace web',
    device: 'Dispositivo registrado',
    book: 'Documento',
    entry: 'Registro',
  }
  return labels[kind] || kind
}

export function ZyModuleWorkspace({
  moduleSlug,
  onNotice,
}: {
  moduleSlug: string
  onNotice: (message: string, isError?: boolean) => void
}) {
  const config = configs[moduleSlug]
  const [query, setQuery] = useState('')
  const [favoritesOnly, setFavoritesOnly] = useState(false)
  const [category, setCategory] = useState('')
  const [creating, setCreating] = useState(false)
  const [busy, setBusy] = useState(false)
  const [title, setTitle] = useState('')
  const [description, setDescription] = useState('')
  const [newCategory, setNewCategory] = useState('')
  const [url, setUrl] = useState('')
  const [file, setFile] = useState<File | null>(null)
  const [editingId, setEditingId] = useState('')
  const [editTitle, setEditTitle] = useState('')
  const [editDescription, setEditDescription] = useState('')
  const [editCategory, setEditCategory] = useState('')

  const key = config
    ? '/api/workspace/' + moduleSlug + '?q=' + encodeURIComponent(query)
      + '&favorites=' + (favoritesOnly ? '1' : '0')
      + '&category=' + encodeURIComponent(category)
    : null
  const { data, error, isLoading, mutate } = useSWR<ResponseData>(key, requestJson, { keepPreviousData: true })
  const items = data?.data ?? []

  const resetForm = () => {
    setTitle('')
    setDescription('')
    setNewCategory('')
    setUrl('')
    setFile(null)
    setCreating(false)
  }

  const createItem = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (!title.trim() && !file) return
    setBusy(true)
    try {
      let body: BodyInit
      const headers: Record<string, string> = {}
      if (file) {
        const form = new FormData()
        form.set('title', title)
        form.set('description', description)
        form.set('category', newCategory)
        form.set('url', url)
        form.set('file', file)
        body = form
      } else {
        headers['Content-Type'] = 'application/json'
        body = JSON.stringify({ title, description, category: newCategory, url })
      }
      const result = await requestJson<{ message: string }>(
        '/api/workspace/' + moduleSlug,
        { method: 'POST', headers, body },
      )
      onNotice(result.message)
      resetForm()
      await mutate()
    } catch (reason) {
      onNotice(reason instanceof Error ? reason.message : 'No se pudo guardar el elemento.', true)
    } finally {
      setBusy(false)
    }
  }

  const patchItem = async (item: WorkspaceItem, payload: Record<string, unknown>) => {
    setBusy(true)
    try {
      await requestJson('/api/workspace/' + moduleSlug + '/' + item.id, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      })
      onNotice('Elemento actualizado.')
      setEditingId('')
      await mutate()
    } catch (reason) {
      onNotice(reason instanceof Error ? reason.message : 'No se pudo actualizar el elemento.', true)
    } finally {
      setBusy(false)
    }
  }

  const deleteItem = async (item: WorkspaceItem) => {
    if (!window.confirm('¿Eliminar «' + item.title + '» de tu espacio privado?')) return
    setBusy(true)
    try {
      const result = await requestJson<{ message: string }>(
        '/api/workspace/' + moduleSlug + '/' + item.id,
        { method: 'DELETE' },
      )
      onNotice(result.message || 'Elemento eliminado.')
      await mutate()
    } catch (reason) {
      onNotice(reason instanceof Error ? reason.message : 'No se pudo eliminar el elemento.', true)
    } finally {
      setBusy(false)
    }
  }

  if (!config) {
    return <section className="rounded-2xl border border-slate-800 bg-[#101722] p-6"><h2 className="text-xl font-semibold">Sección no disponible</h2><p className="mt-2 text-sm text-slate-400">Este módulo todavía no admite elementos personales.</p></section>
  }

  return (
    <section className="grid gap-5">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-xs font-semibold tracking-[.2em] text-blue-300">ESPACIO PERSONAL</p>
          <h1 className="mt-2 text-3xl font-semibold tracking-tight">{config.title}</h1>
          <p className="mt-2 max-w-2xl text-sm text-slate-400">{config.description}</p>
        </div>
        <button type="button" onClick={() => setCreating((value) => !value)} className="inline-flex min-h-10 items-center gap-2 rounded-lg bg-blue-500 px-4 text-sm font-semibold text-white hover:bg-blue-400"><Plus size={16} />Agregar {config.noun}</button>
      </div>

      <div className="grid gap-3 sm:grid-cols-3">
        <article className="rounded-xl border border-slate-800 bg-[#101722] p-4"><span className="text-xs text-slate-500">Elementos</span><strong className="mt-2 block text-2xl tabular-nums">{data?.total ?? 0}</strong></article>
        <article className="rounded-xl border border-slate-800 bg-[#101722] p-4"><span className="text-xs text-slate-500">Favoritos</span><strong className="mt-2 block text-2xl tabular-nums">{items.filter((item) => Boolean(item.is_favorite)).length}</strong></article>
        <article className="rounded-xl border border-slate-800 bg-[#101722] p-4"><span className="text-xs text-slate-500">Almacenamiento</span><strong className="mt-2 block text-2xl tabular-nums">{formatSize(items.reduce((total, item) => total + Number(item.size_bytes || 0), 0))}</strong></article>
      </div>

      {creating && (
        <form onSubmit={createItem} className="grid gap-3 rounded-xl border border-slate-800 bg-[#101722] p-4 sm:p-5">
          <div className="flex items-center justify-between"><h2 className="font-semibold">Agregar a {config.title}</h2><button type="button" onClick={resetForm} aria-label="Cerrar formulario" className="rounded-md p-1 text-slate-400 hover:bg-white/5"><X size={17} /></button></div>
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="grid gap-1.5 text-xs text-slate-400">Nombre<input className="h-10 rounded-lg border border-slate-700 bg-[#080b12] px-3 text-sm text-white" value={title} onChange={(event) => setTitle(event.target.value)} maxLength={160} placeholder="Nombre del elemento" required={!file} /></label>
            <label className="grid gap-1.5 text-xs text-slate-400">Categoría<input className="h-10 rounded-lg border border-slate-700 bg-[#080b12] px-3 text-sm text-white" value={newCategory} onChange={(event) => setNewCategory(event.target.value)} maxLength={80} placeholder="Opcional" /></label>
          </div>
          <label className="grid gap-1.5 text-xs text-slate-400">Descripción<textarea className="min-h-20 rounded-lg border border-slate-700 bg-[#080b12] px-3 py-2 text-sm text-white" value={description} onChange={(event) => setDescription(event.target.value)} maxLength={2000} placeholder="Detalles, notas o información útil" /></label>
          {config.acceptsUrl && <label className="grid gap-1.5 text-xs text-slate-400">URL / Dirección<input type="url" className="h-10 rounded-lg border border-slate-700 bg-[#080b12] px-3 text-sm text-white" value={url} onChange={(event) => setUrl(event.target.value)} placeholder="http://192.168.1.10 o https://..." /></label>}
          {config.acceptsFile && <label className="grid gap-1.5 text-xs text-slate-400">{config.fileLabel}<input type="file" className="block w-full rounded-lg border border-slate-700 bg-[#080b12] px-3 py-2 text-sm text-white file:mr-3 file:rounded-md file:border-0 file:bg-blue-500 file:px-3 file:py-1 file:text-white" accept={moduleSlug === 'music' ? 'audio/*' : moduleSlug === 'cinema' ? 'video/*' : undefined} onChange={(event) => setFile(event.target.files?.[0] ?? null)} /></label>}
          <p className="text-xs text-slate-500">{config.hint}</p>
          <div className="flex flex-wrap gap-2"><button disabled={busy || (!title.trim() && !file)} className="inline-flex min-h-10 items-center gap-2 rounded-lg bg-blue-500 px-4 text-sm font-semibold text-white disabled:opacity-50"><Check size={15} />{busy ? 'Guardando…' : 'Guardar elemento'}</button><button type="button" onClick={resetForm} className="min-h-10 rounded-lg border border-slate-700 px-4 text-sm text-slate-300">Cancelar</button></div>
        </form>
      )}

      <div className="flex flex-wrap items-center gap-2">
        <label className="flex min-h-10 min-w-[220px] flex-1 items-center gap-2 rounded-lg border border-slate-800 bg-[#101722] px-3"><Search size={15} className="text-slate-500" /><input className="w-full bg-transparent text-sm text-slate-200 outline-none" placeholder="Buscar en esta sección..." value={query} onChange={(event) => setQuery(event.target.value)} /></label>
        <select aria-label="Filtrar categoría" className="h-10 rounded-lg border border-slate-800 bg-[#101722] px-3 text-sm text-slate-200" value={category} onChange={(event) => setCategory(event.target.value)}><option value="">Todas las categorías</option>{(data?.categories ?? []).map((value) => <option key={value}>{value}</option>)}</select>
        <button type="button" onClick={() => setFavoritesOnly((value) => !value)} className={'inline-flex h-10 items-center gap-2 rounded-lg border px-3 text-sm ' + (favoritesOnly ? 'border-rose-400/40 bg-rose-400/10 text-rose-200' : 'border-slate-800 bg-[#101722] text-slate-400')}><Heart size={15} fill={favoritesOnly ? 'currentColor' : 'none'} />Favoritos</button>
      </div>

      {isLoading
        ? <div className="rounded-xl border border-slate-800 bg-[#101722] p-8 text-center text-sm text-slate-400"><LoaderCircle className="mx-auto mb-2 animate-spin" />Cargando biblioteca local…</div>
        : error
          ? <div className="rounded-xl border border-amber-400/30 bg-amber-400/5 p-5 text-sm text-amber-100">{error.message}<p className="mt-3"><a className="text-blue-300 underline" href="/login">Iniciar sesión</a></p></div>
          : items.length === 0
            ? <div className="rounded-xl border border-dashed border-slate-700 bg-[#101722]/60 p-10 text-center"><div className="mx-auto grid size-12 place-items-center rounded-xl bg-blue-500/10 text-blue-200"><FilePlus2 size={21} /></div><h2 className="mt-4 font-semibold">Todavía no hay elementos</h2><p className="mx-auto mt-2 max-w-lg text-sm text-slate-400">Agrega tu primer {config.noun} para empezar a organizar esta sección. Los datos se guardan en la base local de tu cuenta.</p><button onClick={() => setCreating(true)} className="mt-4 inline-flex min-h-10 items-center gap-2 rounded-lg bg-blue-500 px-4 text-sm font-semibold text-white"><Plus size={15} />Agregar elemento</button></div>
            : <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">{items.map((item) => {
              const favorite = Boolean(item.is_favorite)
              const fileUrl = item.original_name ? '/api/workspace/' + moduleSlug + '/' + item.id + '/file' : null
              return (
                <article key={item.id} className="overflow-hidden rounded-xl border border-slate-800 bg-[#101722]">
                  {item.kind === 'video' && fileUrl && <video className="aspect-video w-full bg-black object-contain" src={fileUrl} controls preload="metadata" />}
                  {item.kind === 'audio' && fileUrl && <div className="flex min-h-28 items-center justify-center bg-gradient-to-br from-blue-500/15 to-[#101722]"><AudioLines size={38} className="text-blue-300" /></div>}
                  {item.kind === 'audio' && fileUrl && <audio className="w-full px-3 pt-3" src={fileUrl} controls preload="metadata" />}
                  <div className="grid gap-3 p-4">
                    <div className="flex items-start gap-2"><div className="min-w-0 flex-1"><div className="flex flex-wrap items-center gap-2"><span className="rounded-md bg-white/5 px-2 py-1 text-[10px] text-slate-400">{kindLabel(item.kind)}</span>{item.category && <span className="text-[10px] text-blue-300">{item.category}</span>}</div><h3 className="mt-2 break-words font-semibold">{item.title}</h3>{item.description && <p className="mt-1 whitespace-pre-wrap break-words text-xs leading-5 text-slate-400">{item.description}</p>}</div><button type="button" disabled={busy} onClick={() => void patchItem(item, { isFavorite: !favorite })} aria-label={favorite ? 'Quitar de favoritos' : 'Agregar a favoritos'} className={'rounded-lg p-2 ' + (favorite ? 'text-rose-300' : 'text-slate-400 hover:bg-white/5')}><Heart size={17} fill={favorite ? 'currentColor' : 'none'} /></button></div>
                    {item.original_name && <div className="flex items-center gap-2 rounded-lg border border-slate-800 px-3 py-2 text-xs"><FileText size={15} className="text-blue-300" /><span className="min-w-0 flex-1 truncate">{item.original_name}</span><span className="text-slate-500">{formatSize(item.size_bytes)}</span><a href={fileUrl!} className="rounded-md p-1.5 text-blue-300 hover:bg-white/5" aria-label="Descargar archivo"><ArrowDownToLine size={15} /></a></div>}
                    {item.url && <a href={item.url} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-2 break-all text-xs text-blue-300 hover:underline"><Link2 size={14} />{item.url}<ArrowUpRight size={12} /></a>}
                    {editingId === item.id
                      ? <div className="grid gap-2 rounded-lg border border-slate-800 bg-[#080b12] p-3"><input aria-label="Editar nombre" className="h-9 rounded-md border border-slate-700 bg-[#101722] px-2 text-sm" value={editTitle} onChange={(event) => setEditTitle(event.target.value)} /><input aria-label="Editar categoría" className="h-9 rounded-md border border-slate-700 bg-[#101722] px-2 text-sm" value={editCategory} onChange={(event) => setEditCategory(event.target.value)} /><textarea aria-label="Editar descripción" className="min-h-16 rounded-md border border-slate-700 bg-[#101722] px-2 py-2 text-xs" value={editDescription} onChange={(event) => setEditDescription(event.target.value)} /><div className="flex gap-2"><button type="button" disabled={busy} onClick={() => void patchItem(item, { title: editTitle, category: editCategory, description: editDescription })} className="rounded-md bg-blue-500 px-3 py-1.5 text-xs font-medium text-white">Guardar</button><button type="button" onClick={() => setEditingId('')} className="rounded-md border border-slate-700 px-3 py-1.5 text-xs">Cancelar</button></div></div>
                      : <div className="flex items-center justify-between border-t border-slate-800 pt-3"><span className="text-[10px] text-slate-500">{new Intl.DateTimeFormat('es', { dateStyle: 'medium' }).format(new Date(item.created_at))}</span><div className="flex gap-1"><button type="button" disabled={busy} onClick={() => { setEditingId(item.id); setEditTitle(item.title); setEditCategory(item.category || ''); setEditDescription(item.description || '') }} className="rounded-md p-2 text-slate-400 hover:bg-white/5" aria-label="Editar"><Pencil size={14} /></button><button type="button" disabled={busy} onClick={() => void deleteItem(item)} className="rounded-md p-2 text-slate-400 hover:bg-rose-400/10 hover:text-rose-300" aria-label="Eliminar"><Trash2 size={14} /></button></div></div>}
                  </div>
                </article>
              )
            })}</div>}
    </section>
  )
}
