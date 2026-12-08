'use client'

import { useMemo, useState } from 'react'
import useSWR from 'swr'
import {
  Activity, Archive, ArrowRight, ArrowUpRight, BookOpen, Boxes, Clapperboard,
  Cloud, FolderOpen, Gamepad2, Globe, HardDrive, Headphones, Heart,
  LayoutDashboard, LockKeyhole, LogIn, Menu, Monitor, Network, Package,
  Search, Server, Settings, ShieldCheck, Sparkles, X,
} from 'lucide-react'
import { authClient } from '@/lib/auth-client'
import { fetchZyJson, type ZyHealth, type ZyModuleResponse } from '@/lib/zy-api'
import { ZyModuleWorkspace } from '@/components/zy-module-workspace'

type ModuleInfo = { icon: typeof LayoutDashboard; section: string }
const moduleInfo: Record<string, ModuleInfo> = {
  home: { icon: LayoutDashboard, section: 'Inicio' },
  games: { icon: Gamepad2, section: 'Juegos' },
  cinema: { icon: Clapperboard, section: 'Multimedia' },
  music: { icon: Headphones, section: 'Música' },
  files: { icon: FolderOpen, section: 'Archivos' },
  apps: { icon: Package, section: 'Aplicaciones' },
  web: { icon: Globe, section: 'Web local' },
  library: { icon: BookOpen, section: 'Biblioteca' },
  network: { icon: Network, section: 'Red' },
  control: { icon: Settings, section: 'Control' },
  backup: { icon: Archive, section: 'Copias de seguridad' },
}

async function getWorkspaceJson<T>(url: string): Promise<T> {
  const response = await fetch(url, { credentials: 'same-origin', cache: 'no-store' })
  const body = await response.json().catch(() => null)
  if (!response.ok) throw new Error(body?.error || ('HTTP ' + response.status))
  return body as T
}

export function ZyLocalDashboard() {
  const [active, setActive] = useState('home')
  const [mobileOpen, setMobileOpen] = useState(false)
  const [notice, setNotice] = useState('')
  const [noticeError, setNoticeError] = useState(false)
  const [query, setQuery] = useState('')
  const { data: session, isPending: sessionPending } = authClient.useSession()
  const { data: health, error: healthError, isLoading: healthLoading } = useSWR<ZyHealth>(
    '/api/health', fetchZyJson, { refreshInterval: 30000 },
  )
  const { data: moduleResponse, error: moduleError, isLoading: modulesLoading } = useSWR<ZyModuleResponse>(
    '/api/modules', fetchZyJson, { refreshInterval: 30000 },
  )
  const { data: summary } = useSWR<{
    data: {
      total: number
      favorites: number
      sizeBytes: number
      modules: Record<string, { total: number; favorites: number; sizeBytes: number }>
      recent: Array<{ id: string; module_slug: string; kind: string; title: string; category: string | null; url: string | null; original_name: string | null; created_at: string }>
    }
  }>(
    session?.user ? '/api/workspace/summary' : null,
    getWorkspaceJson,
    { refreshInterval: 15000 },
  )

  const moduleCatalog = useMemo(() => moduleResponse?.data
    .filter((record) => record.is_enabled === true || record.is_enabled === 1)
    .map((record) => ({
      slug: record.slug,
      name: record.name,
      description: record.description ?? 'Módulo local',
      icon: moduleInfo[record.slug]?.icon ?? Boxes,
      section: moduleInfo[record.slug]?.section ?? record.name,
    })) ?? [], [moduleResponse])
  const selected = moduleCatalog.find((item) => item.slug === active)
  const visibleModules = moduleCatalog.filter((item) =>
    (item.name + ' ' + item.description).toLowerCase().includes(query.toLowerCase()),
  )
  const signedIn = Boolean(session?.user)
  const userName = session?.user?.name || session?.user?.email || 'Invitado'
  const databaseOk = health?.database === 'connected'

  const showNotice = (message: string, failed = false) => {
    setNotice(message)
    setNoticeError(failed)
  }

  const selectModule = (slug: string) => {
    if (slug === 'control' || slug === 'backup') {
      window.location.href = slug === 'backup' ? '/admin?tab=backups' : '/admin?tab=overview'
      return
    }
    setActive(slug)
    setMobileOpen(false)
    setNotice('')
  }

  return (
    <div className="min-h-screen bg-[#080b12] text-slate-100">
      <aside className={'fixed inset-y-0 left-0 z-40 flex w-[260px] flex-col border-r border-slate-800 bg-[#0b1019] p-4 transition-transform lg:translate-x-0 ' + (mobileOpen ? 'translate-x-0' : '-translate-x-full')}>
        <a href="/" className="flex items-center gap-3 border-b border-slate-800 px-2 pb-5 pt-2">
          <span className="grid size-10 place-items-center rounded-xl border border-blue-400/30 bg-blue-500/10 text-lg font-bold text-blue-200">ZY</span>
          <span><strong className="block text-sm tracking-[.18em]">ZY LOCAL</strong><small className="text-[9px] tracking-[.2em] text-slate-500">PRIVATE NETWORK</small></span>
        </a>
        <div className="my-4 flex items-center gap-3 rounded-xl border border-slate-800 bg-white/[.025] p-3">
          <span className="grid size-9 place-items-center rounded-lg bg-blue-500/10 text-blue-200"><Monitor size={17} /></span>
          <span className="min-w-0 flex-1"><strong className="block text-xs">Servidor local</strong><small className="block text-[10px] text-slate-500">127.0.0.1 · SQLite integrada</small></span>
          <span className={'size-2 rounded-full ' + (databaseOk ? 'bg-emerald-400' : 'bg-amber-400')} />
        </div>
        <nav className="grid gap-1" aria-label="Secciones de ZY LOCAL">
          <p className="px-3 pb-2 pt-3 text-[10px] font-semibold tracking-[.2em] text-slate-500">PLATAFORMA</p>
          {moduleCatalog.map(({ slug, name, icon: Icon }) => (
            <button key={slug} onClick={() => selectModule(slug)} className={'flex min-h-10 items-center gap-3 rounded-lg px-3 text-left text-sm transition ' + (active === slug ? 'bg-blue-500/15 text-blue-200 ring-1 ring-blue-400/20' : 'text-slate-400 hover:bg-white/5 hover:text-white')}>
              <Icon size={17} /><span className="flex-1">{name}</span>{(slug === 'control' || slug === 'backup') && <span className="text-[9px] text-slate-500">ADMIN</span>}
            </button>
          ))}
        </nav>
        <div className="mt-auto border-t border-slate-800 pt-4">
          <a href="/diagnostics" className="mb-3 flex items-center gap-2 rounded-lg px-3 py-2 text-xs text-slate-400 hover:bg-white/5"><Activity size={15} />Diagnóstico local<ArrowUpRight className="ml-auto" size={13} /></a>
          <div className="flex items-center gap-2 rounded-xl border border-slate-800 bg-white/[.025] p-3">
            <span className="grid size-9 place-items-center rounded-full bg-blue-500/15 text-xs font-semibold text-blue-200">{userName.slice(0, 1).toUpperCase()}</span>
            <div className="min-w-0 flex-1"><strong className="block truncate text-xs">{sessionPending ? 'Comprobando…' : userName}</strong><small className="text-[10px] text-slate-500">{signedIn ? 'Sesión activa' : 'Acceso de invitado'}</small></div>
            {signedIn
              ? <button type="button" aria-label="Cerrar sesión" onClick={() => void authClient.signOut().then(() => window.location.reload())} className="rounded-md p-2 text-slate-400 hover:bg-white/5"><LockKeyhole size={15} /></button>
              : <a href="/login" aria-label="Iniciar sesión" className="rounded-md p-2 text-blue-200 hover:bg-white/5"><LogIn size={15} /></a>}
          </div>
        </div>
      </aside>

      {mobileOpen && <button className="fixed inset-0 z-30 bg-black/60 lg:hidden" aria-label="Cerrar menú" onClick={() => setMobileOpen(false)} />}
      <main className="min-h-screen lg:pl-[260px]">
        <header className="sticky top-0 z-20 flex h-16 items-center gap-3 border-b border-slate-800 bg-[#080b12]/90 px-4 backdrop-blur sm:px-7">
          <button type="button" onClick={() => setMobileOpen(true)} className="rounded-lg p-2 text-slate-400 hover:bg-white/5 lg:hidden" aria-label="Abrir menú"><Menu size={19} /></button>
          <div className="min-w-0 flex-1"><p className="text-[10px] text-slate-500">ZY LOCAL / ESPACIO PRIVADO</p><strong className="block truncate text-sm">{selected?.name ?? 'Inicio'}</strong></div>
          <label className="hidden min-w-[180px] max-w-[280px] flex-1 items-center gap-2 rounded-lg border border-slate-800 bg-white/[.025] px-3 py-2 text-xs text-slate-500 sm:flex"><Search size={14} /><input className="w-full bg-transparent text-slate-200 outline-none placeholder:text-slate-600" value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Buscar secciones" /></label>
          <span className="inline-flex items-center gap-2 rounded-full border border-emerald-400/20 bg-emerald-400/5 px-3 py-1.5 text-[10px] font-semibold tracking-wider text-emerald-200"><span className="size-1.5 rounded-full bg-emerald-400" />LOCAL</span>
        </header>

        <div className="mx-auto grid max-w-[1500px] gap-6 p-4 sm:p-7">
          {active === 'home' || !selected ? (
            <>
              <section className="flex flex-wrap items-end justify-between gap-4">
                <div><p className="text-xs font-semibold tracking-[.24em] text-blue-300">TU RED, TU ESPACIO</p><h1 className="mt-2 text-3xl font-semibold tracking-tight sm:text-4xl">Bienvenido a <span className="text-blue-300">ZY LOCAL.</span></h1><p className="mt-2 text-sm text-slate-400">Tus herramientas, archivos y bibliotecas en un entorno privado.</p></div>
                <div className="rounded-lg border border-slate-800 bg-white/[.025] px-3 py-2 text-xs text-slate-400"><Cloud className="mr-2 inline" size={14} />Diseñado para uso local</div>
              </section>
              <section className="relative overflow-hidden rounded-2xl border border-blue-400/20 bg-gradient-to-br from-[#14243a] via-[#111a29] to-[#0d121c] p-6 sm:p-9">
                <div className="pointer-events-none absolute -right-20 -top-32 size-96 rounded-full border border-blue-300/10" /><div className="pointer-events-none absolute -right-2 -top-20 size-64 rounded-full border border-blue-300/10" />
                <div className="relative max-w-2xl"><span className="inline-flex items-center gap-2 rounded-full border border-blue-300/20 bg-blue-300/10 px-3 py-1 text-[10px] font-semibold tracking-wider text-blue-200"><Sparkles size={13} />CENTRO DIGITAL PRIVADO</span><h2 className="mt-4 text-3xl font-semibold leading-tight sm:text-4xl">Todo organizado.<br /><span className="text-blue-300">Bajo tu control.</span></h2><p className="mt-3 max-w-xl text-sm leading-6 text-slate-300">Guarda enlaces, registra dispositivos y administra tus archivos y colecciones. Los datos de cada cuenta permanecen separados.</p><button onClick={() => selectModule('files')} className="mt-5 inline-flex items-center gap-2 rounded-lg bg-blue-500 px-4 py-2.5 text-sm font-semibold text-white hover:bg-blue-400">Abrir mis archivos <ArrowRight size={15} /></button></div>
              </section>
              <section className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
                {[
                  { label: 'Elementos guardados', value: summary?.data.total ?? '—', icon: Boxes },
                  { label: 'Favoritos', value: summary?.data.favorites ?? '—', icon: Heart },
                  { label: 'Almacenamiento privado', value: ((summary?.data.sizeBytes ?? 0) / 1024 / 1024).toFixed(1) + ' MB', icon: HardDrive },
                  { label: 'Base local', value: healthLoading ? 'Verificando' : databaseOk ? 'Conectada' : 'Revisar', icon: Server },
                ].map(({ label, value, icon: Icon }) => <article key={label} className="rounded-xl border border-slate-800 bg-[#101722] p-4"><Icon size={17} className="text-blue-300" /><span className="mt-3 block text-xs text-slate-500">{label}</span><strong className="mt-1 block text-2xl font-semibold tabular-nums">{value}</strong></article>)}
              </section>
              <section>
                <div className="mb-3 flex items-end justify-between"><div><p className="text-[10px] font-semibold tracking-[.2em] text-slate-500">TU ECOSISTEMA</p><h2 className="mt-1 text-lg font-semibold">Todas las secciones</h2></div><span className="text-xs text-slate-500">{moduleCatalog.length} módulos</span></div>
                <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
                  {visibleModules.filter((item) => item.slug !== 'home').map(({ slug, name, description, icon: Icon }) => (
                    <button key={slug} onClick={() => selectModule(slug)} className="group flex min-h-24 items-center gap-4 rounded-xl border border-slate-800 bg-[#101722] p-4 text-left transition hover:border-blue-400/30 hover:bg-[#141f30]">
                      <span className="grid size-11 place-items-center rounded-xl bg-blue-500/10 text-blue-200"><Icon size={20} /></span>
                      <span className="min-w-0 flex-1"><strong className="block text-sm">{name}</strong><small className="mt-1 block text-xs leading-5 text-slate-500">{description}</small><small className="mt-2 inline-block text-[10px] text-blue-300">{summary?.data.modules[slug]?.total ?? 0} elementos personales</small></span>
                      <ArrowUpRight size={15} className="text-slate-600 transition group-hover:text-blue-200" />
                    </button>
                  ))}
                </div>
                {moduleError && <p className="mt-3 text-xs text-amber-200">No se pudo cargar el catálogo de secciones.</p>}
                {modulesLoading && <p className="mt-3 text-xs text-slate-500">Consultando módulos locales…</p>}
              </section>
              {signedIn && (summary?.data.recent?.length ?? 0) > 0 && <section><div className="mb-3"><p className="text-[10px] font-semibold tracking-[.2em] text-slate-500">TU ACTIVIDAD</p><h2 className="mt-1 text-lg font-semibold">Añadidos recientemente</h2></div><div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-4">{summary!.data.recent.map((item) => { const Icon = moduleInfo[item.module_slug]?.icon ?? Boxes; return <button key={item.id} onClick={() => selectModule(item.module_slug)} className="flex min-w-0 items-center gap-3 rounded-xl border border-slate-800 bg-[#101722] p-3 text-left hover:border-blue-400/30"><span className="grid size-9 place-items-center rounded-lg bg-blue-500/10 text-blue-200"><Icon size={16} /></span><span className="min-w-0 flex-1"><strong className="block truncate text-xs">{item.title}</strong><small className="mt-1 block text-[10px] text-slate-500">{moduleInfo[item.module_slug]?.section ?? item.module_slug} · {new Intl.DateTimeFormat('es', { dateStyle: 'medium' }).format(new Date(item.created_at))}</small></span><ArrowUpRight size={13} className="text-slate-500" /></button> })}</div></section>}
              <section className="grid gap-3 md:grid-cols-2">
                <article className="rounded-xl border border-slate-800 bg-[#101722] p-5"><div className="flex items-center gap-2 text-sm font-semibold"><ShieldCheck size={17} className="text-emerald-300" />Privacidad por cuenta</div><p className="mt-2 text-xs leading-5 text-slate-500">Cada elemento y archivo está asociado a la cuenta que lo creó. Las rutas de descarga requieren sesión y propiedad del recurso.</p></article>
                <article className="rounded-xl border border-slate-800 bg-[#101722] p-5"><div className="flex items-center gap-2 text-sm font-semibold"><HardDrive size={17} className="text-blue-300" />Almacenamiento local</div><p className="mt-2 text-xs leading-5 text-slate-500">Los archivos se guardan en el directorio privado de datos de ZY LOCAL, no en un servicio externo.</p></article>
              </section>
              {healthError && <p className="text-xs text-amber-200">No se pudo comprobar el estado de SQLite: {healthError.message}</p>}
            </>
          ) : !signedIn ? (
            <section className="rounded-2xl border border-slate-800 bg-[#101722] p-8 text-center"><LockKeyhole className="mx-auto text-blue-300" size={28} /><h1 className="mt-4 text-xl font-semibold">Inicia sesión para abrir {selected.name}</h1><p className="mt-2 text-sm text-slate-400">Cada usuario tiene una biblioteca privada e independiente.</p><a href="/login" className="mt-5 inline-flex items-center gap-2 rounded-lg bg-blue-500 px-4 py-2 text-sm font-semibold text-white"><LogIn size={15} />Iniciar sesión</a></section>
          ) : (
            <ZyModuleWorkspace moduleSlug={active} onNotice={showNotice} />
          )}
          <footer className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-800 pt-4 text-[10px] text-slate-600"><span>ZY LOCAL · PRIVATE NETWORK</span><span>SQLite integrada · {databaseOk ? 'Conectada' : healthLoading ? 'Comprobando' : 'Revisar'}</span></footer>
        </div>
      </main>
      {notice && <div role="status" className={'fixed bottom-5 right-5 z-50 flex max-w-[min(420px,calc(100vw-40px))] items-center gap-3 rounded-xl border px-4 py-3 text-sm shadow-2xl ' + (noticeError ? 'border-rose-400/30 bg-[#24151a] text-rose-100' : 'border-emerald-400/30 bg-[#10231e] text-emerald-100')}><span className="flex-1">{notice}</span><button aria-label="Cerrar aviso" onClick={() => setNotice('')}><X size={15} /></button></div>}
    </div>
  )
}
