'use client'

import { useMemo, useState } from 'react'
import useSWR from 'swr'
import {
  Activity, Archive, ArrowUpRight, Bell, Blocks, BookOpen, Check, ChevronDown,
  CircleHelp, Clapperboard, CloudOff, Command, Database, FolderOpen, Gamepad2,
  HardDrive, Headphones, LayoutDashboard, LockKeyhole, Menu, Monitor, Network,
  Package, Search, Settings2, ShieldCheck, Signal, Sparkles, Wifi, X,
} from 'lucide-react'
import { fetchZyJson, type ZyHealth, type ZyModuleResponse, zyApiBase, zyApiConfigured } from '@/lib/zy-api'

type ModuleItem = { slug: string; name: string; description: string; icon: typeof LayoutDashboard; href: string }
const modules: ModuleItem[] = [
  { slug: 'home', name: 'ZY Home', description: 'Resumen de tu espacio digital', icon: LayoutDashboard, href: 'Inicio' },
  { slug: 'games', name: 'ZY Games', description: 'Servidores y juegos LAN', icon: Gamepad2, href: 'Juegos' },
  { slug: 'cinema', name: 'ZY Cinema', description: 'Películas, series y vídeo', icon: Clapperboard, href: 'Multimedia' },
  { slug: 'music', name: 'ZY Music', description: 'Tu biblioteca de audio', icon: Headphones, href: 'Música' },
  { slug: 'files', name: 'ZY Files', description: 'Archivos y carpetas privadas', icon: FolderOpen, href: 'Archivos' },
  { slug: 'apps', name: 'ZY Apps', description: 'Aplicaciones de la red', icon: Package, href: 'Aplicaciones' },
  { slug: 'web', name: 'ZY Web', description: 'Herramientas web locales', icon: Blocks, href: 'Web local' },
  { slug: 'library', name: 'ZY Library', description: 'Libros, guías y documentos', icon: BookOpen, href: 'Biblioteca' },
  { slug: 'network', name: 'ZY Network', description: 'Dispositivos y conectividad', icon: Network, href: 'Red' },
  { slug: 'control', name: 'ZY Control', description: 'Administración del sistema', icon: Settings2, href: 'Control' },
  { slug: 'backup', name: 'ZY Backup', description: 'Copias de seguridad', icon: Archive, href: 'Copias' },
]

const moduleIcons: Record<string, ModuleItem['icon']> = Object.fromEntries(
  modules.map(({ slug, icon }) => [slug, icon]),
)

export function ZyLocalDashboard() {
  const [active, setActive] = useState('Inicio')
  const [query, setQuery] = useState('')
  const [mobileOpen, setMobileOpen] = useState(false)
  const [notice, setNotice] = useState('')
  const [filter, setFilter] = useState('Todos')
  const healthUrl = zyApiConfigured ? `${zyApiBase}/api/health` : null
  const modulesUrl = zyApiConfigured ? `${zyApiBase}/api/modules` : null
  const { data: health, error: healthError, isLoading: healthLoading } = useSWR<ZyHealth>(healthUrl, fetchZyJson, { refreshInterval: 30000, revalidateOnFocus: true })
  const { data: moduleResponse, error: moduleError, isLoading: modulesLoading } = useSWR<ZyModuleResponse>(modulesUrl, fetchZyJson, { refreshInterval: 30000, revalidateOnFocus: true })
  const moduleCatalog = useMemo(() => moduleResponse?.data
    .filter((record) => record.is_enabled === true || record.is_enabled === 1)
    .map((record) => ({
      slug: record.slug,
      name: record.name,
      description: record.description ?? 'Módulo local',
      icon: moduleIcons[record.slug] ?? Blocks,
      href: record.name.replace(/^ZY\s*/i, ''),
    })) ?? modules, [moduleResponse])
  const filteredModules = useMemo(() => moduleCatalog.filter((module) =>
    `${module.name} ${module.description}`.toLowerCase().includes(query.toLowerCase())
    && (filter === 'Todos' || (filter === 'Multimedia' ? ['cinema', 'music'].includes(module.slug) : ['games', 'apps', 'web'].includes(module.slug)))
  ), [moduleCatalog, query, filter])
  const databaseStatus = !zyApiConfigured
    ? { value: 'No configurada', note: 'Define NEXT_PUBLIC_ZY_API_URL', tone: 'blue' }
    : healthLoading
      ? { value: 'Comprobando', note: 'Consultando PHP y MariaDB', tone: 'blue' }
      : health?.database === 'connected'
        ? { value: 'Conectada', note: 'API PHP responde correctamente', tone: 'green' }
        : { value: 'Sin conexión', note: healthError?.message ?? 'Servicio local no disponible', tone: 'violet' }
  const statusCards = [
    { title: 'Base de datos', ...databaseStatus, icon: Database },
    { title: 'Servicios', value: 'Sin verificar', note: 'No hay monitor de servicios conectado', icon: Activity, tone: 'violet' },
    { title: 'Almacenamiento', value: 'Sin verificar', note: 'No hay agente de Windows conectado', icon: HardDrive, tone: 'green' },
  ]
  const moduleSourceNote = !zyApiConfigured
    ? 'Vista del catálogo inicial; configura la URL para leer módulos desde MariaDB.'
    : moduleError
      ? 'No se pudo cargar el catálogo desde la API PHP.'
      : modulesLoading
        ? 'Consultando el catálogo de MariaDB…'
        : moduleResponse ? 'Catálogo cargado desde la base de datos local.' : 'No hay módulos disponibles.'

  const selectModule = (name: string) => {
    setActive(name)
    setMobileOpen(false)
    if (name !== 'Inicio') setNotice(`${name}: el módulo está preparado para conectarse al servicio local.`)
    else setNotice('')
  }

  return (
    <div className="zy-shell">
      <aside className={`zy-sidebar ${mobileOpen ? 'zy-sidebar-open' : ''}`}>
        <a className="zy-brand" href="#inicio" onClick={() => selectModule('Inicio')} aria-label="ZY Local inicio">
          <span className="brand-mark"><span /></span>
          <span className="brand-copy"><strong>ZY LOCAL</strong><small>PRIVATE NETWORK</small></span>
        </a>
        <div className="workspace-label">ESPACIO PERSONAL <ChevronDown size={13} /></div>
        <div className="server-chip"><span className="server-icon"><Monitor size={16} /></span><span><strong>Mi servidor</strong><small>Windows · Agente pendiente</small></span><span className="chip-dot" /></div>
        <nav className="side-nav" aria-label="Navegación principal">
          <p className="nav-heading">PLATAFORMA</p>
          {modules.map(({ name, icon: Icon }) => <button key={name} className={`nav-link ${active === name.replace('ZY ', '') ? 'selected' : ''}`} onClick={() => selectModule(name.replace('ZY ', ''))}><Icon size={17} strokeWidth={1.8} /><span>{name}</span>{name === 'ZY Control' && <span className="nav-live" />}</button>)}
        </nav>
        <div className="sidebar-bottom">
          <div className="help-card"><div className="help-icon"><CircleHelp size={16} /></div><div><strong>¿Necesitas ayuda?</strong><span>Guía de instalación</span></div><ArrowUpRight size={14} /></div>
          <button className="profile-row" onClick={() => setNotice('No hay una sesión activa. La autenticación local todavía no está implementada.')}><span className="avatar">—</span><span><strong>Sin sesión</strong><small>Autenticación pendiente</small></span><ChevronDown size={15} /></button>
        </div>
      </aside>
      {mobileOpen && <button className="mobile-scrim" aria-label="Cerrar menú" onClick={() => setMobileOpen(false)} />}
      <main className="zy-main" id="inicio">
        <header className="topbar">
          <button className="mobile-menu icon-button" aria-label="Abrir menú" onClick={() => setMobileOpen(true)}><Menu size={19} /></button>
          <div className="breadcrumb"><span>Espacio personal</span><span className="crumb-slash">/</span><strong>{active}</strong></div>
          <div className="top-actions"><label className="search-box"><Search size={16} /><input aria-label="Buscar módulos" placeholder="Buscar módulos..." value={query} onChange={(event) => setQuery(event.target.value)} /><kbd><Command size={11} /> K</kbd></label><button className="icon-button notification" aria-label="Notificaciones" onClick={() => setNotice('Las notificaciones estarán disponibles al conectar el módulo PHP correspondiente.')}><Bell size={17} /><i /></button><span className="top-divider" /><span className="local-indicator"><span /> LOCAL</span></div>
        </header>
        <div className="page-content">
          <section className="welcome-row"><div><div className="eyebrow"><span className="eyebrow-line" /> TU RED, TU ESPACIO</div><h1>Todo en un mismo <span>lugar.</span></h1><p className="welcome-copy">Tu mundo digital privado, disponible en tu red local.</p></div><div className="date-pill"><span className="date-dot" /> ENTORNO LOCAL <span className="date-divider" /> <CloudOff size={14} /> DISEÑADO PARA OFFLINE</div></section>
          <section className="hero-card"><div className="hero-grid" /><div className="hero-content"><div className="hero-badge"><Sparkles size={13} /> TU CENTRO DIGITAL</div><h2>Bienvenido a<br /><span>ZY LOCAL.</span></h2><p>Un espacio privado para tus archivos, juegos y contenido.<br className="desktop-break" /> Todo bajo tu control, dentro de tu propia red.</p><button className="primary-button" onClick={() => selectModule('Control')}>Explorar plataforma <ArrowUpRight size={15} /></button></div><div className="hero-visual" aria-hidden="true"><div className="orbit orbit-one" /><div className="orbit orbit-two" /><div className="orbit orbit-three" /><div className="hero-core"><div className="core-glyph">ZY<span>.</span></div><small>LOCAL FIRST</small></div><div className="orbit-node node-a"><ShieldCheck size={16} /></div><div className="orbit-node node-b"><Database size={16} /></div><div className="orbit-node node-c"><Wifi size={16} /></div><div className="hero-caption"><span /> RED PRIVADA <span className="caption-divider">·</span> DATOS LOCALES</div></div><div className="hero-index">01 <span>/</span> 04</div></section>
          <section className="stats-grid" aria-label="Estado actual del sistema">{statusCards.map(({ title, value, note, icon: Icon, tone }) => <article className="stat-card" key={title}><div className={`stat-icon ${tone}`}><Icon size={17} /></div><div className="stat-copy"><span>{title}</span><strong>{value}</strong><small><span className="status-muted" />{note}</small></div><span className="stat-arrow"><ArrowUpRight size={14} /></span></article>)}</section>
          <section className="section-head"><div><div className="section-kicker">TU ECOSISTEMA</div><h2>Módulos de la plataforma</h2><p>{moduleSourceNote}</p></div><button className="text-link" onClick={() => selectModule('Control')}>Administrar módulos <ArrowUpRight size={14} /></button></section>
          <div className="filter-row" role="group" aria-label="Filtrar módulos">{['Todos', 'Multimedia', 'Aplicaciones'].map((item) => <button className={`filter-chip ${filter === item ? 'active' : ''}`} key={item} onClick={() => setFilter(item)}>{item}</button>)}<span className="module-count">{filteredModules.length} MÓDULOS</span></div>
          <section className="module-grid" aria-label="Módulos disponibles">{filteredModules.length > 0 ? filteredModules.map(({ name, description, icon: Icon, href }) => <button className="module-card" key={name} onClick={() => selectModule(href)}><span className="module-icon"><Icon size={18} strokeWidth={1.8} /></span><span className="module-card-copy"><strong>{name}</strong><small>{description}</small></span><span className="module-launch"><ArrowUpRight size={14} /></span></button>) : <p className="module-empty">No hay módulos que coincidan con esta búsqueda o filtro.</p>}</section>
          <section className="bottom-grid"><article className="activity-panel"><div className="panel-heading"><div><div className="section-kicker">ESTADO DEL SISTEMA</div><h3>Actividad reciente</h3></div><button className="panel-action" onClick={() => setNotice('El agente local todavía no ha enviado actividad.')}>Ver registro <ArrowUpRight size={13} /></button></div><div className="empty-state"><span className="empty-icon"><Activity size={17} /></span><div><strong>Esperando al agente local</strong><p>La actividad aparecerá cuando el portal se conecte con el servicio de Windows.</p></div><span className="waiting-pill"><i /> SIN DATOS</span></div></article><article className="quick-panel"><div className="section-kicker">ACCESO RÁPIDO</div><h3>Tu espacio privado</h3><p>Los datos del servidor se mostrarán después de completar la instalación local.</p><div className="quick-row"><span className="quick-icon"><LockKeyhole size={15} /></span><span>Autenticación</span><span className="quick-value muted-value">Pendiente</span></div><div className="quick-row"><span className="quick-icon"><Signal size={15} /></span><span>Conectividad</span><span className="quick-value muted-value">Pendiente</span></div></article></section>
          <footer className="footer"><span><span className="footer-mark">ZY</span> ZY LOCAL <span className="footer-copy">Tu mundo digital privado.</span></span><span className="footer-right"><span className="footer-status" /> FUNCIONAMIENTO LOCAL <span className="footer-version">v0.1 · PREPARACIÓN</span></span></footer>
        </div>
      </main>
      {notice && <div className="notice-toast" role="status"><span className="toast-check"><Check size={14} /></span><span>{notice}</span><button aria-label="Cerrar aviso" onClick={() => setNotice('')}><X size={15} /></button></div>}
    </div>
  )
}
