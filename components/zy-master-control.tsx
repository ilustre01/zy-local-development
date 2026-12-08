'use client'

import { useMemo, useState } from 'react'
import useSWR from 'swr'
import { useRouter } from 'next/navigation'
import { authClient } from '@/lib/auth-client'
import {
  Activity, AppWindow, Archive, ArrowLeft, Blocks, Check, ChevronRight,
  CircleAlert, Database, Gauge, LayoutDashboard, LockKeyhole, Menu, Network, RefreshCw,
  RotateCw, Search, Server, Settings, Shield, ShieldCheck, Users, X,
} from 'lucide-react'

type TabKey = 'overview' | 'users' | 'admins' | 'modules' | 'services' | 'applications' | 'settings' | 'audit' | 'database' | 'backups'
type AdminResponse<T> = { data: T }
type UserRow = { id: string; name: string; email: string; status: 'active' | 'suspended'; roles: string | null; createdAt: string }
type AdminRow = UserRow & { permissions: string | null; modules: string | null }
type ModuleRow = { slug: string; name: string; description: string | null; is_enabled: number | boolean; sort_order: number }
type ServiceRow = { slug: string; name: string; service_type: string; status: string; last_checked_at: string | null; configured: number; local_url?: string | null; process_id?: number; uptime_seconds?: number }
type ServiceRuntime = { processId: number; uptimeSeconds: number; host: string; port: number | null; loopbackOnly: boolean; controller: 'electron' | 'node' | 'smoke-test' }
type ServiceAgentSnapshot = { online: boolean; controller: string; heartbeatAt: string | null; processId: number | null; coreServerRunning: boolean; capabilities: string[]; lastCommand: { id: string; action: string; status: 'running' | 'success' | 'failed'; completedAt: string | null; message: string | null } | null }
type ServiceResponse = AdminResponse<ServiceRow[]> & {
  runtime?: ServiceRuntime
  agent?: ServiceAgentSnapshot
  actions?: { start: boolean; stop: boolean; restart: boolean; restartCore: boolean; reason: string }
}
type AppRow = { id: number; name: string; app_type: string; url: string | null; status: string; updated_at: string }
type BackupEntry = { fileName: string; createdAt: string; sizeBytes: number; sha256: string | null; integrity: string; integrityCheckedAt: string | null }
type BackupOverview = { status: string; message: string; directory: string; databaseSizeBytes: number; integrity: string; count: number; totalSizeBytes: number; backups: BackupEntry[] }
type Permission = string

const navigation: { key: TabKey; label: string; icon: typeof LayoutDashboard }[] = [
  { key: 'overview', label: 'Resumen', icon: LayoutDashboard },
  { key: 'users', label: 'Usuarios', icon: Users },
  { key: 'admins', label: 'Administradores', icon: ShieldCheck },
  { key: 'modules', label: 'Módulos', icon: Blocks },
  { key: 'services', label: 'Servicios', icon: Server },
  { key: 'applications', label: 'Aplicaciones', icon: AppWindow },
  { key: 'settings', label: 'Configuración', icon: Settings },
  { key: 'audit', label: 'Auditoría', icon: Activity },
  { key: 'database', label: 'Base de datos', icon: Database },
  { key: 'backups', label: 'Respaldos', icon: Archive },
]

const tabPermissions: Partial<Record<TabKey, string>> = {
  overview: 'admin.dashboard.read',
  users: 'admin.users.read',
  modules: 'admin.modules.read',
  services: 'admin.services.read',
  applications: 'admin.applications.read',
  settings: 'admin.settings.read',
  audit: 'admin.audit.read',
  database: 'admin.database.read',
  backups: 'admin.backups.read',
}

const permissionLabels: Record<string, string> = {
  'admin.dashboard.read': 'Dashboard',
  'admin.users.read': 'Consultar usuarios',
  'admin.users.manage': 'Suspender usuarios',
  'admin.modules.read': 'Consultar módulos',
  'admin.modules.manage': 'Gestionar módulos',
  'admin.settings.read': 'Consultar configuración',
  'admin.settings.manage': 'Editar preferencias globales',
  'admin.services.read': 'Consultar servicios',
  'admin.audit.read': 'Consultar auditoría',
  'admin.database.read': 'Diagnósticos de base de datos',
  'admin.applications.read': 'Consultar aplicaciones',
  'admin.applications.manage': 'Gestionar aplicaciones',
  'admin.backups.read': 'Consultar respaldos',
}

async function getAdminJson<T>(url: string): Promise<T> {
  const response = await fetch(url, {
    cache: 'no-store',
    credentials: 'same-origin',
    headers: { Accept: 'application/json' },
    signal: AbortSignal.timeout(12_000),
  })
  const body: unknown = await response.json().catch(() => null)
  if (!response.ok) {
    const message = body && typeof body === 'object' && 'error' in body && typeof body.error === 'string'
      ? body.error
      : `La API respondió con HTTP ${response.status}.`
    throw new Error(message)
  }
  if (!body || typeof body !== 'object') throw new Error('La API devolvió una respuesta JSON no válida.')
  return body as T
}

function Metric({ label, value, note, icon: Icon }: { label: string; value: string | number; note: string; icon: typeof Users }) {
  return (
    <article className="rounded-xl border border-border bg-card p-4 sm:p-5">
      <div className="flex items-start justify-between gap-3">
        <div className="grid gap-2">
          <span className="text-xs font-medium text-muted-foreground">{label}</span>
          <strong className="text-2xl font-semibold tracking-tight">{value}</strong>
          <span className="text-xs text-muted-foreground">{note}</span>
        </div>
        <span className="grid size-9 place-items-center rounded-lg bg-primary/10 text-primary"><Icon aria-hidden="true" size={17} /></span>
      </div>
    </article>
  )
}

function Status({ value }: { value: string }) {
  const positive = ['active', 'running', 'installed', 'connected', 'operational', 'success'].includes(value.toLowerCase())
  const negative = ['suspended', 'error', 'failed', 'denied', 'offline'].includes(value.toLowerCase())
  return <span className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-medium ${positive ? 'bg-emerald-400/10 text-emerald-300' : negative ? 'bg-rose-400/10 text-rose-300' : 'bg-muted text-muted-foreground'}`}><span className="size-1.5 rounded-full bg-current" />{value}</span>
}

function TableWrap({ children }: { children: React.ReactNode }) {
  return <div className="overflow-x-auto rounded-xl border border-border"><table className="w-full min-w-[620px] border-collapse text-left text-sm">{children}</table></div>
}

function SectionTitle({ title, description, action }: { title: string; description: string; action?: React.ReactNode }) {
  return <div className="mb-5 flex flex-wrap items-end justify-between gap-3"><div><h2 className="text-lg font-semibold">{title}</h2><p className="mt-1 text-sm text-muted-foreground">{description}</p></div>{action}</div>
}

export function ZyMasterControl({ adminName, isSuperAdmin, permissions, initialTab }: { adminName: string; isSuperAdmin: boolean; permissions: string[]; initialTab?: string }) {
  const [active, setActive] = useState<TabKey>(() => {
    const validTabs: TabKey[] = ['overview', 'users', 'admins', 'modules', 'services', 'applications', 'settings', 'audit', 'database', 'backups']
    return validTabs.includes(initialTab as TabKey) ? initialTab as TabKey : 'overview'
  })
  const [mobileNav, setMobileNav] = useState(false)
  const [search, setSearch] = useState('')
  const [statusFilter, setStatusFilter] = useState('')
  const [notice, setNotice] = useState('')
  const [noticeError, setNoticeError] = useState(false)
  const [selectedUser, setSelectedUser] = useState('')
  const [selectedPermissions, setSelectedPermissions] = useState<string[]>(['admin.dashboard.read'])
  const [selectedModules, setSelectedModules] = useState<string[]>([])
  const [newApp, setNewApp] = useState({ name: '', appType: 'Web', url: '' })
  const [setting, setSetting] = useState({ key: 'platform.name', value: '' })
  const [backupBusy, setBackupBusy] = useState(false)
  const [serviceControlBusy, setServiceControlBusy] = useState(false)
  const router = useRouter()

  const { data: overview, error: overviewError, mutate: refreshOverview } = useSWR<AdminResponse<Record<string, any>>>('/api/admin/overview', getAdminJson, { refreshInterval: 30000 })
  const usersUrl = active === 'users' || active === 'admins' ? `/api/admin/users?q=${encodeURIComponent(search)}&status=${encodeURIComponent(statusFilter)}` : null
  const { data: users, mutate: refreshUsers } = useSWR<AdminResponse<UserRow[]>>(usersUrl, getAdminJson)
  const { data: admins, mutate: refreshAdmins } = useSWR<AdminResponse<AdminRow[]> & { availablePermissions?: string[] }>(
    active === 'admins' ? '/api/admin/admins' : null,
    getAdminJson,
  )
  const { data: modules, mutate: refreshModules } = useSWR<AdminResponse<ModuleRow[]>>(active === 'modules' || active === 'admins' ? '/api/admin/modules' : null, getAdminJson)
  const { data: services, mutate: refreshServices } = useSWR<ServiceResponse>(active === 'services' ? '/api/admin/services' : null, getAdminJson, { refreshInterval: 2500 })
  const { data: applications, mutate: refreshApplications } = useSWR<AdminResponse<AppRow[]>>(active === 'applications' ? '/api/admin/applications' : null, getAdminJson)
  const { data: settings, mutate: refreshSettings } = useSWR<AdminResponse<{ setting_key: string; setting_value: string | null; updated_at: string }[]>>(active === 'settings' ? '/api/admin/settings' : null, getAdminJson)
  const { data: audit, mutate: refreshAudit } = useSWR<AdminResponse<any[]>>(active === 'audit' ? '/api/admin/audit' : null, getAdminJson)
  const {
    data: database,
    error: databaseError,
    isLoading: databaseLoading,
    isValidating: databaseValidating,
    mutate: refreshDatabase,
  } = useSWR<AdminResponse<Record<string, any>>>(active === 'database' ? '/api/admin/database' : null, getAdminJson, {
    shouldRetryOnError: false,
    revalidateOnFocus: false,
  })
  const {
    data: backups,
    error: backupsError,
    isLoading: backupsLoading,
    isValidating: backupsValidating,
    mutate: refreshBackups,
  } = useSWR<AdminResponse<BackupOverview>>(active === 'backups' ? '/api/admin/backups' : null, getAdminJson, {
    shouldRetryOnError: false,
    revalidateOnFocus: false,
  })

  const filteredUsers = useMemo(() => users?.data ?? [], [users])
  const metrics = overview?.data
  const can = (permission: string) => permissions.includes(permission)
  const runAction = async (url: string, method: string, payload?: unknown) => {
    setNotice('')
    setNoticeError(false)
    try {
      const response = await fetch(url, {
        method,
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: payload === undefined ? undefined : JSON.stringify(payload),
      })
      const body = await response.json().catch(() => ({}))
      if (!response.ok) throw new Error(body.error ?? 'La operación no se pudo completar.')
      setNotice(typeof body.message === 'string' ? body.message : 'Cambios guardados y registrados en auditoría.')
      await Promise.all([refreshOverview(), refreshUsers(), refreshAdmins(), refreshModules(), refreshServices(), refreshApplications(), refreshSettings(), refreshBackups(), refreshAudit()])
    } catch (error) {
      setNoticeError(true)
      setNotice(error instanceof Error ? error.message : 'La operación no se pudo completar.')
    }
  }

  const runBackupAction = async (payload: { action: 'create' } | { action: 'verify'; fileName: string }) => {
    setBackupBusy(true)
    try {
      await runAction('/api/admin/backups', 'POST', payload)
    } finally {
      setBackupBusy(false)
    }
  }

  const restartCoreService = async () => {
    if (!window.confirm('¿Reiniciar el servidor integrado de ZY LOCAL? La conexión local se interrumpirá brevemente.')) return
    setServiceControlBusy(true)
    try {
      await runAction('/api/admin/services/control', 'POST', { action: 'restart-core' })
    } finally {
      setServiceControlBusy(false)
    }
  }

  const pickTab = (tab: TabKey) => {
    setActive(tab)
    setMobileNav(false)
  }

  const toggleInList = (items: string[], setItems: (next: string[]) => void, value: string) => {
    setItems(items.includes(value) ? items.filter((item) => item !== value) : [...items, value])
  }

  const saveAdministrator = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (!selectedUser || !window.confirm('¿Confirmas la asignación o actualización de este administrador y sus permisos?')) return
    await runAction('/api/admin/admins', 'POST', { userId: selectedUser, enabled: true, permissions: selectedPermissions, modules: selectedModules })
  }

  const renderOverview = () => {
    if (overviewError) return <div className="rounded-xl border border-rose-400/30 bg-rose-400/5 p-5 text-sm text-rose-200">No se pudo consultar el dashboard desde SQLite: {overviewError.message}</div>
    if (!metrics) return <div className="rounded-xl border border-border bg-card p-5 text-sm text-muted-foreground">Consultando datos reales de la plataforma…</div>
    const databaseInfo = metrics.database
    return <>
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <Metric label="Usuarios" value={metrics.users?.total ?? 0} note={`${metrics.users?.active ?? 0} activos · ${metrics.users?.suspended ?? 0} suspendidos`} icon={Users} />
        <Metric label="Administradores" value={metrics.users?.administrators ?? 0} note={`${metrics.users?.superAdmins ?? 0} SUPER_ADMIN`} icon={ShieldCheck} />
        <Metric label="Módulos" value={`${metrics.modules?.enabled ?? 0}/${metrics.modules?.total ?? 0}`} note="Activos sobre el catálogo real" icon={Blocks} />
        <Metric label="Servicios activos" value={metrics.services?.running ?? 0} note={`${metrics.services?.stopped ?? 0} detenidos · ${metrics.services?.total ?? 0} registrados`} icon={Server} />
        <Metric label="Aplicaciones" value={metrics.applications?.total ?? 0} note={`${metrics.applications?.installed ?? 0} marcadas instaladas`} icon={AppWindow} />
        <Metric label="Base de datos" value={databaseInfo?.status === 'connected' ? 'Conectada' : 'Sin verificar'} note={`${databaseInfo?.engine ?? 'SQLite/SQLite'} · ${formatBytes(databaseInfo?.sizeBytes ?? 0)}`} icon={Database} />
        <Metric label="Integraciones" value="Sin inventario" note="El proyecto no expone un catálogo de estados" icon={Network} />
        <Metric label="Estado general" value={metrics.platform?.status === 'operational' ? 'Operativa' : 'Revisar'} note={`${databaseInfo?.migrations ?? 0} migraciones registradas`} icon={Gauge} />
      </div>
      <section className="mt-6 rounded-xl border border-border bg-card p-4 sm:p-5">
        <SectionTitle title="Actividad reciente" description="Eventos administrativos guardados en la base de datos." action={<button onClick={() => pickTab('audit')} className="text-sm text-primary hover:underline">Ver auditoría</button>} />
        <RecentActivity rows={metrics.recentActivity ?? []} />
      </section>
      {(metrics.alerts?.length ?? 0) > 0 && <div className="mt-4 rounded-xl border border-amber-300/30 bg-amber-300/5 p-4 text-sm text-amber-100">{metrics.alerts.map((alert: string) => <p key={alert}>{alert}</p>)}</div>}
    </>
  }

  const renderUsers = () => <>
    <SectionTitle title="Usuarios" description="Cuentas de Better Auth. Los cambios de estado revocan sus sesiones activas." action={<div className="flex flex-wrap items-center gap-2"><label className="flex items-center gap-2 rounded-lg border border-border bg-card px-3 py-2 text-sm"><Search aria-hidden="true" size={15} /><input className="w-40 bg-transparent outline-none placeholder:text-muted-foreground" value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Buscar usuario" aria-label="Buscar usuarios" /></label><label className="sr-only" htmlFor="user-status-filter">Filtrar usuarios por estado</label><select id="user-status-filter" className="rounded-lg border border-border bg-card px-3 py-2 text-sm" value={statusFilter} onChange={(event) => setStatusFilter(event.target.value)}><option value="">Todos los estados</option><option value="active">Activos</option><option value="suspended">Suspendidos</option></select></div>} />
    <TableWrap><thead className="bg-muted/60 text-xs uppercase tracking-wide text-muted-foreground"><tr>{['Cuenta', 'Rol', 'Estado', 'Alta', 'Acción'].map((heading) => <th key={heading} className="px-4 py-3 font-medium">{heading}</th>)}</tr></thead><tbody className="divide-y divide-border">{filteredUsers.map((user) => <tr key={user.id}><td className="px-4 py-3"><strong className="block font-medium">{user.name}</strong><span className="text-xs text-muted-foreground">{user.email}</span></td><td className="px-4 py-3 text-xs">{(user.roles ?? 'USER').split(',').join(', ')}</td><td className="px-4 py-3"><Status value={user.status} /></td><td className="px-4 py-3 text-xs text-muted-foreground">{formatDate(user.createdAt)}</td><td className="px-4 py-3">{can('admin.users.manage') && <button disabled={(user.roles ?? '').includes('SUPER_ADMIN')} onClick={() => { const next = user.status === 'suspended' ? 'active' : 'suspended'; if (window.confirm(`${next === 'suspended' ? 'Suspender' : 'Reactivar'} a ${user.email}?`)) void runAction(`/api/admin/users/${encodeURIComponent(user.id)}`, 'PATCH', { status: next }) }} className="rounded-md border border-border px-3 py-1.5 text-xs hover:bg-accent disabled:cursor-not-allowed disabled:opacity-40">{user.status === 'suspended' ? 'Reactivar' : 'Suspender'}</button>}</td></tr>)}{filteredUsers.length === 0 && <EmptyRow columns={5} label="No se encontraron usuarios." />}</tbody></TableWrap>
  </>

  const renderAdmins = () => <>
    <SectionTitle title="Administradores" description="Delegación por usuario y permisos explícitos. SUPER_ADMIN no se puede delegar ni modificar." />
    <form onSubmit={saveAdministrator} className="mb-5 grid gap-5 rounded-xl border border-border bg-card p-4 sm:p-5">
      <label className="grid gap-2 text-sm font-medium">Usuario registrado
        <select className="h-10 rounded-lg border border-border bg-background px-3" value={selectedUser} onChange={(event) => { const id = event.target.value; setSelectedUser(id); const current = admins?.data.find((item) => item.id === id); setSelectedPermissions(current?.permissions?.split(',').filter(Boolean) ?? ['admin.dashboard.read']); setSelectedModules(current?.modules?.split(',').filter(Boolean) ?? []) }} required>
          <option value="">Selecciona una cuenta</option>
          {(users?.data ?? []).filter((user) => !(user.roles ?? '').includes('SUPER_ADMIN')).map((user) => <option key={user.id} value={user.id}>{user.name} · {user.email}</option>)}
        </select>
      </label>
      <div className="grid gap-5 lg:grid-cols-2">
        <fieldset className="grid gap-2"><legend className="mb-2 text-sm font-medium">Permisos delegados</legend>{(admins?.availablePermissions ?? []).filter((permission) => permission !== 'admin.administrators.manage').map((permission) => <label key={permission} className="flex items-center gap-2 text-sm text-muted-foreground"><input type="checkbox" checked={selectedPermissions.includes(permission)} onChange={() => toggleInList(selectedPermissions, setSelectedPermissions, permission)} className="accent-primary" />{permissionLabels[permission] ?? permission}</label>)}</fieldset>
        <fieldset className="grid gap-2"><legend className="mb-2 text-sm font-medium">Acceso por módulo</legend>{(modules?.data ?? []).map((module) => <label key={module.slug} className="flex items-center gap-2 text-sm text-muted-foreground"><input type="checkbox" checked={selectedModules.includes(module.slug)} onChange={() => toggleInList(selectedModules, setSelectedModules, module.slug)} className="accent-primary" />{module.name}</label>)}</fieldset>
      </div>
      <div><button type="submit" disabled={!selectedUser} className="rounded-lg bg-primary px-4 py-2.5 text-sm font-semibold text-primary-foreground disabled:opacity-50">Guardar permisos</button></div>
    </form>
    <TableWrap><thead className="bg-muted/60 text-xs uppercase tracking-wide text-muted-foreground"><tr>{['Administrador', 'Estado', 'Permisos', 'Módulos', 'Acción'].map((heading) => <th key={heading} className="px-4 py-3 font-medium">{heading}</th>)}</tr></thead><tbody className="divide-y divide-border">{(admins?.data ?? []).map((admin: any) => <tr key={admin.id}><td className="px-4 py-3"><strong className="block font-medium">{admin.name}</strong><span className="text-xs text-muted-foreground">{admin.email}</span></td><td className="px-4 py-3"><Status value={admin.status} /></td><td className="px-4 py-3 text-xs">{admin.permissions?.split(',').length ?? 0}</td><td className="px-4 py-3 text-xs">{admin.modules?.split(',').length ?? 0}</td><td className="px-4 py-3"><button onClick={() => { if (window.confirm(`Revocar la asignación administrativa de ${admin.email}?`)) void runAction('/api/admin/admins', 'POST', { userId: admin.id, enabled: false, permissions: [], modules: [] }) }} className="rounded-md border border-border px-3 py-1.5 text-xs hover:bg-accent">Revocar</button></td></tr>)}{(admins?.data ?? []).length === 0 && <EmptyRow columns={5} label="No hay administradores secundarios asignados." />}</tbody></TableWrap>
  </>

  const renderModules = () => <>
    <SectionTitle title="Control de módulos" description="El catálogo procede de SQLite. Home y Control permanecen protegidos como dependencias críticas." />
    <TableWrap><thead className="bg-muted/60 text-xs uppercase tracking-wide text-muted-foreground"><tr>{['Módulo', 'Descripción', 'Estado', 'Acción'].map((heading) => <th key={heading} className="px-4 py-3 font-medium">{heading}</th>)}</tr></thead><tbody className="divide-y divide-border">{(modules?.data ?? []).map((module) => { const enabled = module.is_enabled === true || module.is_enabled === 1; const protectedModule = ['home', 'control'].includes(module.slug); return <tr key={module.slug}><td className="px-4 py-3 font-medium">{module.name}</td><td className="px-4 py-3 text-xs text-muted-foreground">{module.description ?? '—'}</td><td className="px-4 py-3"><Status value={enabled ? 'active' : 'disabled'} /></td><td className="px-4 py-3">{can('admin.modules.manage') && <button disabled={protectedModule} onClick={() => { if (window.confirm(`${enabled ? 'Desactivar' : 'Activar'} ${module.name}?`)) void runAction('/api/admin/modules', 'PATCH', { slug: module.slug, enabled: !enabled }) }} className="rounded-md border border-border px-3 py-1.5 text-xs hover:bg-accent disabled:opacity-40">{enabled ? 'Desactivar' : 'Activar'}</button>}</td></tr>})}</tbody></TableWrap>
  </>

  const renderServices = () => <>
    <SectionTitle
      title="Servicios locales"
      description="Estado real del proceso principal y catálogo de servicios registrados en SQLite."
      action={isSuperAdmin && services?.actions?.restartCore ? <button type="button" disabled={serviceControlBusy} onClick={() => void restartCoreService()} className="inline-flex min-h-10 items-center gap-2 rounded-lg bg-primary px-4 text-sm font-semibold text-primary-foreground disabled:cursor-not-allowed disabled:opacity-50"><RotateCw aria-hidden="true" size={15} className={serviceControlBusy ? 'animate-spin' : ''} />{serviceControlBusy ? 'Reiniciando…' : 'Reiniciar servidor'}</button> : undefined}
    />
    {services?.runtime && <section className={`mb-4 rounded-xl border p-5 ${services.runtime.loopbackOnly ? 'border-emerald-400/20 bg-emerald-400/5' : 'border-amber-400/30 bg-amber-400/5'}`}>
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <div className="flex flex-wrap items-center gap-2"><h3 className="font-semibold">Servidor principal</h3><Status value={services.runtime.loopbackOnly ? 'running' : 'network_check_required'} /></div>
          <p className="mt-1 text-sm text-muted-foreground">{services.runtime.controller === 'electron' ? 'Proceso Node.js supervisado por Electron' : 'Proceso Node.js local'} · PID {services.runtime.processId}</p>
        </div>
        <div className="grid min-w-[220px] gap-1 text-right text-xs text-muted-foreground">
          <span>Escucha: {services.runtime.host}:{services.runtime.port ?? '—'}</span>
          <span>Tiempo activo: {formatDuration(services.runtime.uptimeSeconds)}</span>
        </div>
      </div>
      <p className={`mt-3 text-xs ${services.runtime.loopbackOnly ? 'text-emerald-200' : 'text-amber-100'}`}>
        {services.runtime.loopbackOnly ? 'Acceso limitado a este equipo mediante loopback.' : 'La dirección de escucha no es loopback. Comprueba el aislamiento de red antes de continuar.'}
      </p>
    </section>}
    {services?.agent && <section className="mb-4 rounded-xl border border-border bg-card p-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div><h3 className="text-sm font-semibold">Agente local de Windows</h3><p className="mt-1 text-xs text-muted-foreground">Canal local firmado entre el servidor y Electron. No abre puertos de control ni acepta comandos arbitrarios.</p></div>
        <Status value={services.agent.online ? 'running' : 'offline'} />
      </div>
      {services.agent.lastCommand && <p className="mt-3 text-xs text-muted-foreground">Última operación: reinicio del servidor · <Status value={services.agent.lastCommand.status} />{services.agent.lastCommand.completedAt ? ' · ' + formatDate(services.agent.lastCommand.completedAt) : ''}</p>}
    </section>}
    <TableWrap><thead className="bg-muted/60 text-xs uppercase tracking-wide text-muted-foreground"><tr>{['Servicio', 'Tipo', 'Estado', 'Configuración', 'Última actividad'].map((heading) => <th key={heading} className="px-4 py-3 font-medium">{heading}</th>)}</tr></thead><tbody className="divide-y divide-border">{(services?.data ?? []).map((service) => <tr key={service.slug}><td className="px-4 py-3 font-medium">{service.name}</td><td className="px-4 py-3 text-xs text-muted-foreground">{service.service_type}</td><td className="px-4 py-3"><Status value={service.status} /></td><td className="px-4 py-3 text-xs text-muted-foreground">{service.local_url ?? (service.configured ? 'Configurado' : 'Sin URL')}</td><td className="px-4 py-3 text-xs text-muted-foreground">{service.last_checked_at ? formatDate(service.last_checked_at) : 'Sin comprobación'}</td></tr>)}{(services?.data ?? []).length === 0 && <EmptyRow columns={5} label="No hay servicios registrados." />}</tbody></TableWrap>
    <p className="mt-3 text-xs text-muted-foreground">{services?.actions?.reason ?? 'El panel no tiene permisos para controlar procesos externos.'}</p>
  </>

  const renderApplications = () => <>
    <SectionTitle title="Aplicaciones instaladas" description="Inventario administrativo persistido en SQLite; registrar una aplicación no ejecuta comandos ni instala software." />
    {can('admin.applications.manage') && <form onSubmit={(event) => { event.preventDefault(); void runAction('/api/admin/applications', 'POST', { ...newApp, url: newApp.url || null }).then(() => setNewApp({ name: '', appType: 'Web', url: '' })) }} className="mb-5 grid gap-3 rounded-xl border border-border bg-card p-4 sm:grid-cols-[1fr_150px_1fr_auto] sm:items-end">
      <label className="grid gap-1.5 text-xs text-muted-foreground">Nombre<input className="h-10 rounded-lg border border-border bg-background px-3 text-sm text-foreground" value={newApp.name} onChange={(event) => setNewApp({ ...newApp, name: event.target.value })} required maxLength={160} /></label>
      <label className="grid gap-1.5 text-xs text-muted-foreground">Tipo<input className="h-10 rounded-lg border border-border bg-background px-3 text-sm text-foreground" value={newApp.appType} onChange={(event) => setNewApp({ ...newApp, appType: event.target.value })} required maxLength={80} /></label>
      <label className="grid gap-1.5 text-xs text-muted-foreground">URL (opcional)<input type="url" className="h-10 rounded-lg border border-border bg-background px-3 text-sm text-foreground" value={newApp.url} onChange={(event) => setNewApp({ ...newApp, url: event.target.value })} placeholder="https://..." /></label>
      <button className="h-10 rounded-lg bg-primary px-4 text-sm font-semibold text-primary-foreground">Agregar</button>
    </form>}
    <TableWrap><thead className="bg-muted/60 text-xs uppercase tracking-wide text-muted-foreground"><tr>{['Aplicación', 'Tipo', 'Estado', 'Enlace', 'Acción'].map((heading) => <th key={heading} className="px-4 py-3 font-medium">{heading}</th>)}</tr></thead><tbody className="divide-y divide-border">{(applications?.data ?? []).map((app) => <tr key={app.id}><td className="px-4 py-3 font-medium">{app.name}</td><td className="px-4 py-3 text-xs text-muted-foreground">{app.app_type}</td><td className="px-4 py-3"><Status value={app.status} /></td><td className="px-4 py-3 text-xs">{app.url ? <a className="text-primary hover:underline" href={app.url} target="_blank" rel="noreferrer">Abrir</a> : '—'}</td><td className="px-4 py-3">{can('admin.applications.manage') && <button onClick={() => { const status = app.status === 'installed' ? 'disabled' : 'installed'; if (window.confirm(`${status === 'disabled' ? 'Desactivar' : 'Activar'} ${app.name}?`)) void runAction(`/api/admin/applications/${app.id}`, 'PATCH', { status }) }} className="rounded-md border border-border px-3 py-1.5 text-xs hover:bg-accent">{app.status === 'installed' ? 'Desactivar' : 'Activar'}</button>}</td></tr>)}{(applications?.data ?? []).length === 0 && <EmptyRow columns={5} label="No hay aplicaciones en el inventario." />}</tbody></TableWrap>
  </>

  const renderSettings = () => <>
    <SectionTitle title="Configuración global" description="Preferencias seguras permitidas. Credenciales, sesiones y red no se exponen en esta interfaz." />
    {can('admin.settings.manage') && <form onSubmit={(event) => { event.preventDefault(); void runAction('/api/admin/settings', 'PUT', setting).then(() => setSetting({ ...setting, value: '' })) }} className="mb-5 grid gap-3 rounded-xl border border-border bg-card p-4 sm:grid-cols-[1fr_1fr_auto] sm:items-end">
      <label className="grid gap-1.5 text-xs text-muted-foreground">Preferencia<select className="h-10 rounded-lg border border-border bg-background px-3 text-sm text-foreground" value={setting.key} onChange={(event) => setSetting({ ...setting, key: event.target.value })}>{['platform.name', 'platform.locale', 'platform.theme', 'platform.logo_url', 'platform.icon_url', 'platform.default_module', 'platform.access_mode'].map((key) => <option key={key}>{key}</option>)}</select></label>
      <label className="grid gap-1.5 text-xs text-muted-foreground">Valor<input className="h-10 rounded-lg border border-border bg-background px-3 text-sm text-foreground" value={setting.value} onChange={(event) => setSetting({ ...setting, value: event.target.value })} maxLength={500} required /></label>
      <button className="h-10 rounded-lg bg-primary px-4 text-sm font-semibold text-primary-foreground">Guardar</button>
    </form>}
    <TableWrap><thead className="bg-muted/60 text-xs uppercase tracking-wide text-muted-foreground"><tr><th className="px-4 py-3 font-medium">Clave</th><th className="px-4 py-3 font-medium">Valor</th><th className="px-4 py-3 font-medium">Actualizada</th></tr></thead><tbody className="divide-y divide-border">{(settings?.data ?? []).map((item) => <tr key={item.setting_key}><td className="px-4 py-3 font-medium">{item.setting_key}</td><td className="px-4 py-3 text-muted-foreground">{item.setting_value || '—'}</td><td className="px-4 py-3 text-xs text-muted-foreground">{formatDate(item.updated_at)}</td></tr>)}{(settings?.data ?? []).length === 0 && <EmptyRow columns={3} label="No hay preferencias guardadas." />}</tbody></TableWrap>
  </>

  const renderAudit = () => <>
    <SectionTitle title="Auditoría inmutable desde la aplicación" description="Los eventos se consultan desde SQLite. No existe una acción para editar o borrar registros." />
    <TableWrap><thead className="bg-muted/60 text-xs uppercase tracking-wide text-muted-foreground"><tr>{['Fecha', 'Administrador', 'Acción', 'Módulo / entidad', 'Resultado'].map((heading) => <th key={heading} className="px-4 py-3 font-medium">{heading}</th>)}</tr></thead><tbody className="divide-y divide-border">{(audit?.data ?? []).map((row) => <tr key={row.id}><td className="px-4 py-3 text-xs text-muted-foreground">{formatDate(row.created_at)}</td><td className="px-4 py-3">{row.actor_email ?? 'Sistema'}</td><td className="px-4 py-3 font-medium">{row.action}</td><td className="px-4 py-3 text-xs text-muted-foreground">{row.entity_type ?? '—'}{row.entity_id ? ` · ${row.entity_id}` : ''}</td><td className="px-4 py-3"><Status value={row.result} /></td></tr>)}{(audit?.data ?? []).length === 0 && <EmptyRow columns={5} label="No hay registros de auditoría." />}</tbody></TableWrap>
  </>

  const renderDatabase = () => <>
    <SectionTitle
      title="Diagnóstico SQLite / SQLite"
      description="Metadatos y migraciones leídos desde metadatos de SQLite. Nunca se muestran contraseñas."
      action={<button type="button" onClick={() => void refreshDatabase()} disabled={databaseValidating} className="inline-flex min-h-10 items-center gap-2 rounded-lg border border-border bg-card px-3 text-sm hover:bg-accent disabled:opacity-60"><RefreshCw aria-hidden="true" size={15} className={databaseValidating ? 'animate-spin' : ''} />Volver a comprobar</button>}
    />
    {databaseLoading ? <p role="status" className="rounded-xl border border-border bg-card p-5 text-sm text-muted-foreground">Consultando SQLite/SQLite…</p>
      : databaseError ? <div role="alert" className="rounded-xl border border-rose-400/30 bg-rose-400/5 p-5 text-sm text-rose-200"><p className="font-medium">Falló la API de diagnóstico</p><p className="mt-1">{databaseError.name === 'TimeoutError' ? 'La petición superó el límite de 12 segundos.' : databaseError.message}</p><p className="mt-2 text-rose-100/80">Comprueba tu sesión, los permisos admin.database.read, SQLite en la base de datos local y los logs del servidor Next.js.</p></div>
      : database?.data ? <>
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4"><Metric label="Estado de conexión" value={database.data.status === 'connected' ? 'Conectada' : 'Revisar'} note={`${database.data.engine} · ${database.data.database ?? 'base no seleccionada'}`} icon={database.data.status === 'connected' ? Check : CircleAlert} /><Metric label="Motor" value={database.data.engine} note={`Versión ${database.data.version}`} icon={Server} /><Metric label="Tablas" value={database.data.tableCount} note={`${formatBytes(database.data.sizeBytes)} aproximados`} icon={Blocks} /><Metric label="Migraciones" value={database.data.migrationsTableExists ? database.data.migrations.length : 'Tabla ausente'} note={database.data.pendingMigrations?.length ? `${database.data.pendingMigrations.length} pendientes` : 'Sin pendientes detectadas'} icon={Database} /></div>
        {database.data.missingTables?.length > 0 && <p className="mt-4 rounded-lg border border-amber-400/20 bg-amber-400/5 p-3 text-sm text-amber-100">Tablas pendientes: {database.data.missingTables.join(', ')}</p>}
        {database.data.pendingMigrations?.length > 0 && <p className="mt-4 rounded-lg border border-amber-400/20 bg-amber-400/5 p-3 text-sm text-amber-100">Migraciones pendientes: {database.data.pendingMigrations.join(', ')}</p>}
        {!database.data.migrationsTableExists && <p className="mt-4 rounded-lg border border-amber-400/20 bg-amber-400/5 p-3 text-sm text-amber-100">No existe schema_migrations; todavía no se puede verificar el historial aplicado.</p>}
        <div className="mt-5"><TableWrap><thead className="bg-muted/60 text-xs uppercase tracking-wide text-muted-foreground"><tr>{['Tabla', 'Motor', 'Tamaño aproximado'].map((heading) => <th key={heading} className="px-4 py-3 font-medium">{heading}</th>)}</tr></thead><tbody className="divide-y divide-border">{database.data.tables.map((table: any) => <tr key={table.name}><td className="px-4 py-3 font-medium">{table.name}</td><td className="px-4 py-3 text-xs text-muted-foreground">{table.engine ?? '—'}</td><td className="px-4 py-3 text-xs text-muted-foreground">{formatBytes(table.sizeBytes)}</td></tr>)}</tbody></TableWrap></div>
      </>
      : <p role="alert" className="rounded-xl border border-amber-400/20 bg-amber-400/5 p-5 text-sm text-amber-100">La API respondió, pero no devolvió los datos esperados. Vuelve a comprobar y revisa los logs de Next.js.</p>}
  </>;

  const renderBackups = () => {
    return (
    <>
    <SectionTitle
      title="Respaldos de SQLite"
      description="Crea y verifica copias manuales de la base local. Solo SUPER_ADMIN puede ejecutar estas operaciones."
      action={<button type="button" disabled={!isSuperAdmin || backupBusy || backupsValidating} onClick={() => { if (window.confirm('¿Crear ahora una copia completa de la base local?')) void runBackupAction({ action: 'create' }) }} className="inline-flex min-h-10 items-center gap-2 rounded-lg bg-primary px-4 text-sm font-semibold text-primary-foreground disabled:cursor-not-allowed disabled:opacity-50"><Archive size={15} aria-hidden="true" />{backupBusy ? 'Procesando…' : 'Crear copia ahora'}</button>}
    />
    {backupsLoading ? <p role="status" className="rounded-xl border border-border bg-card p-5 text-sm text-muted-foreground">Consultando las copias locales…</p>
      : backupsError ? <div role="alert" className="rounded-xl border border-rose-400/30 bg-rose-400/5 p-5 text-sm text-rose-200">No se pudo consultar el almacén de respaldos: {backupsError.message}</div>
      : backups?.data ? <>
        <div className="grid gap-3 sm:grid-cols-3">
          <Metric label="Copias disponibles" value={backups.data.count} note="Archivos de respaldo encontrados" icon={Archive} />
          <Metric label="Espacio de copias" value={formatBytes(backups.data.totalSizeBytes)} note={backups.data.directory} icon={Database} />
          <Metric label="Base original" value={formatBytes(backups.data.databaseSizeBytes)} note={backups.data.integrity === 'ok' ? 'Integridad actual correcta' : 'Revisar integridad'} icon={Server} />
        </div>
        <div className="mt-4 rounded-xl border border-border bg-card p-4 text-sm text-muted-foreground">{backups.data.message}</div>
        <TableWrap><thead className="bg-muted/60 text-xs uppercase tracking-wide text-muted-foreground"><tr>{['Copia', 'Creada', 'Tamaño', 'Estado', 'SHA-256', 'Acción'].map((heading) => <th key={heading} className="px-4 py-3 font-medium">{heading}</th>)}</tr></thead><tbody className="divide-y divide-border">
          {backups.data.backups.map((item) => <tr key={item.fileName}>
            <td className="px-4 py-3 font-medium">{item.fileName}</td>
            <td className="px-4 py-3 text-xs text-muted-foreground">{formatDate(item.createdAt)}</td>
            <td className="px-4 py-3 text-xs text-muted-foreground">{formatBytes(item.sizeBytes)}</td>
            <td className="px-4 py-3"><Status value={item.integrity === 'ok' ? 'success' : 'review'} /></td>
            <td className="px-4 py-3 font-mono text-[10px] text-muted-foreground">{item.sha256 ? item.sha256.slice(0, 16) + '…' : 'Sin manifiesto'}</td>
            <td className="px-4 py-3"><button type="button" disabled={!isSuperAdmin || backupBusy} onClick={() => { if (window.confirm('¿Verificar integridad, estructura y SHA-256 de esta copia?')) void runBackupAction({ action: 'verify', fileName: item.fileName }) }} className="rounded-md border border-border px-3 py-1.5 text-xs hover:bg-accent disabled:opacity-50">Verificar</button></td>
          </tr>)}
          {backups.data.backups.length === 0 && <EmptyRow columns={6} label="Todavía no hay copias de seguridad. Usa «Crear copia ahora» para generar la primera." />}
        </tbody></TableWrap>
        {!isSuperAdmin && <p className="mt-3 text-xs text-amber-200">Solo SUPER_ADMIN puede crear y verificar copias.</p>}
        <p className="mt-4 text-xs text-muted-foreground">Las copias incluyen la información de cuentas y sesiones y se guardan localmente bajo el perfil de Windows. No están cifradas por separado. La restauración asistida y la programación automática siguen pendientes.</p>
      </> : <p role="alert" className="rounded-xl border border-amber-400/20 bg-amber-400/5 p-5 text-sm text-amber-100">La API no devolvió el inventario de respaldos.</p>}
  </>
    )
  }

  const content: Record<TabKey, React.ReactNode> = {
    overview: renderOverview(),
    users: renderUsers(),
    admins: renderAdmins(),
    modules: renderModules(),
    services: renderServices(),
    applications: renderApplications(),
    settings: renderSettings(),
    audit: renderAudit(),
    database: renderDatabase(),
    backups: renderBackups(),
  }

  return (
    <div className="min-h-screen bg-background text-foreground">
      <aside className={`fixed inset-y-0 left-0 z-40 flex w-[258px] flex-col border-r border-border bg-card transition-transform lg:translate-x-0 ${mobileNav ? 'translate-x-0' : '-translate-x-full'}`}>
        <div className="flex h-16 items-center gap-3 border-b border-border px-5"><span className="grid size-9 place-items-center rounded-xl bg-primary/15 text-primary"><Shield aria-hidden="true" size={18} /></span><div><strong className="block text-sm tracking-wide">ZY MASTER</strong><span className="text-[10px] uppercase tracking-[0.18em] text-muted-foreground">Control central</span></div><button className="ml-auto rounded-md p-2 text-muted-foreground hover:bg-accent lg:hidden" aria-label="Cerrar navegación" onClick={() => setMobileNav(false)}><X size={16} /></button></div>
        <div className="px-4 py-4"><div className="rounded-xl border border-border bg-background/70 p-3"><span className="text-[10px] uppercase tracking-widest text-muted-foreground">Instancia</span><strong className="mt-1 block text-sm">ZY LOCAL</strong><span className="mt-2 inline-flex items-center gap-2 text-xs text-emerald-300"><span className="size-1.5 rounded-full bg-emerald-300" />Panel protegido</span></div></div>
        <nav className="flex-1 overflow-y-auto px-3 pb-4" aria-label="Navegación de administración"><p className="px-3 py-2 text-[10px] font-semibold uppercase tracking-[0.16em] text-muted-foreground">Administración</p>{navigation.filter(({ key }) => key === 'admins' ? isSuperAdmin : Boolean(tabPermissions[key] && permissions.includes(tabPermissions[key]!))).map(({ key, label, icon: Icon }) => <button key={key} onClick={() => pickTab(key)} className={`mb-1 flex min-h-10 w-full items-center gap-3 rounded-lg px-3 text-left text-sm transition-colors ${active === key ? 'bg-primary/12 font-medium text-primary' : 'text-muted-foreground hover:bg-accent hover:text-foreground'}`} aria-current={active === key ? 'page' : undefined}><Icon aria-hidden="true" size={16} /><span>{label}</span>{active === key && <ChevronRight className="ml-auto" aria-hidden="true" size={14} />}</button>)}</nav>
        <div className="border-t border-border p-4"><div className="flex items-center gap-3"><span className="grid size-9 place-items-center rounded-full bg-primary/15 text-sm font-semibold text-primary">{adminName.charAt(0).toUpperCase()}</span><div className="min-w-0"><strong className="block truncate text-xs">{adminName}</strong><span className="text-[10px] text-muted-foreground">{isSuperAdmin ? 'SUPER_ADMIN' : 'ADMIN'}</span></div><a className="ml-auto rounded-md p-2 text-muted-foreground hover:bg-accent" href="/" aria-label="Volver a ZY LOCAL"><ArrowLeft size={15} /></a></div></div>
      </aside>
      {mobileNav && <button aria-label="Cerrar menú" onClick={() => setMobileNav(false)} className="fixed inset-0 z-30 bg-black/60 lg:hidden" />}
      <main className="min-h-screen lg:pl-[258px]">
        <header className="sticky top-0 z-20 flex h-16 items-center justify-between border-b border-border bg-background/90 px-4 backdrop-blur sm:px-7"><div className="flex items-center gap-3"><button className="rounded-md p-2 text-muted-foreground hover:bg-accent lg:hidden" aria-label="Abrir navegación" onClick={() => setMobileNav(true)}><Menu size={18} /></button><div className="text-xs text-muted-foreground">ZY LOCAL <span className="px-2">/</span><strong className="text-foreground">{navigation.find((item) => item.key === active)?.label}</strong></div></div><div className="flex items-center gap-2"><div className="hidden items-center gap-2 rounded-full border border-border px-3 py-1.5 text-xs text-muted-foreground sm:flex"><LockKeyhole aria-hidden="true" size={13} /> Sesión verificada</div><button onClick={async () => { await authClient.signOut(); router.replace('/login'); router.refresh() }} className="rounded-lg border border-border px-3 py-2 text-xs text-muted-foreground hover:bg-accent hover:text-foreground">Cerrar sesión</button></div></header>
        <div className="mx-auto max-w-[1440px] px-4 py-6 sm:px-7 sm:py-8">
          <div className="mb-6 flex flex-wrap items-end justify-between gap-4"><div><p className="text-[10px] font-semibold uppercase tracking-[0.2em] text-primary">ZY MASTER CONTROL</p><h1 className="mt-2 text-2xl font-semibold tracking-tight sm:text-3xl">{navigation.find((item) => item.key === active)?.label}</h1><p className="mt-2 text-sm text-muted-foreground">Centro de gobierno seguro de tu plataforma privada.</p></div><div className="hidden items-center gap-2 rounded-lg border border-border bg-card px-3 py-2 text-xs text-muted-foreground sm:flex"><ShieldCheck aria-hidden="true" size={15} className="text-primary" /> Acceso auditado</div></div>
          {notice && <div role="status" className={`mb-4 flex items-center justify-between gap-3 rounded-lg border p-3 text-sm ${noticeError ? 'border-rose-400/30 bg-rose-400/5 text-rose-200' : 'border-emerald-400/30 bg-emerald-400/5 text-emerald-200'}`}><span>{notice}</span><button onClick={() => setNotice('')} aria-label="Cerrar aviso"><X size={15} /></button></div>}
          {content[active]}
          <footer className="mt-8 flex flex-wrap items-center justify-between gap-2 border-t border-border pt-4 text-xs text-muted-foreground"><span>ZY LOCAL · MASTER CONTROL</span><span>Datos servidos por APIs del servidor y SQLite/SQLite</span></footer>
        </div>
      </main>
    </div>
  )
}

function RecentActivity({ rows }: { rows: any[] }) {
  if (!rows.length) return <div className="rounded-lg border border-dashed border-border px-4 py-8 text-center text-sm text-muted-foreground">Aún no hay eventos registrados.</div>
  return <div className="grid gap-2">{rows.map((row) => <div key={row.id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border/70 px-3 py-3"><div className="flex items-center gap-3"><span className="grid size-8 place-items-center rounded-lg bg-primary/10 text-primary"><Activity aria-hidden="true" size={15} /></span><div><strong className="block text-sm font-medium">{row.action}</strong><span className="text-xs text-muted-foreground">{row.actor_email ?? 'Sistema'}{row.entity_type ? ` · ${row.entity_type}` : ''}</span></div></div><span className="text-xs text-muted-foreground">{formatDate(row.created_at)}</span></div>)}</div>
}

function EmptyRow({ columns, label }: { columns: number; label: string }) {
  return <tr><td colSpan={columns} className="px-4 py-8 text-center text-sm text-muted-foreground">{label}</td></tr>
}

function formatDate(value: string | Date) {
  const date = new Date(value)
  return Number.isNaN(date.getTime()) ? '—' : new Intl.DateTimeFormat('es', { dateStyle: 'medium', timeStyle: 'short' }).format(date)
}

function formatDuration(totalSeconds: number) {
  const seconds = Math.max(0, Math.floor(totalSeconds))
  const hours = Math.floor(seconds / 3600)
  const minutes = Math.floor((seconds % 3600) / 60)
  const remainder = seconds % 60
  if (hours > 0) return `${hours} h ${minutes} min`
  if (minutes > 0) return `${minutes} min ${remainder} s`
  return `${remainder} s`
}

function formatBytes(bytes: number) {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B'
  const units = ['B', 'KB', 'MB', 'GB', 'TB']
  const index = Math.min(Math.floor(Math.log(bytes) / Math.log(1024)), units.length - 1)
  return `${(bytes / 1024 ** index).toFixed(index ? 1 : 0)} ${units[index]}`
}
