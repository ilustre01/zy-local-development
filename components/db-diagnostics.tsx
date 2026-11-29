'use client'

import Link from 'next/link'
import useSWR from 'swr'
import { ArrowLeft, Check, CircleAlert, RefreshCw } from 'lucide-react'
import { fetchZyJson, type ZyHealth } from '@/lib/zy-api'

const checkLabels = [
  ['server', 'Servidor MySQL'],
  ['database', 'Base de datos'],
  ['query', 'Consulta de prueba'],
  ['tables', 'Tablas y columnas'],
  ['migrations', 'Migraciones'],
  ['initialization', 'SUPER_ADMIN'],
] as const

function formatCheck(value: string | undefined) {
  if (value === 'connected' || value === 'exists' || value === 'passed' || value === 'ready' || value === 'current' || value === 'initialized') return 'Verificado'
  if (value === 'not_checked' || value === 'unknown') return 'Sin comprobar'
  if (value === 'pending_owner') return 'Pendiente de inicializar'
  if (value === 'missing' || value === 'unreachable' || value === 'failed' || value === 'incomplete' || value === 'pending' || value === 'table_missing' || value === 'checksum_mismatch' || value?.startsWith('inconsistent')) return 'Revisar'
  return 'Pendiente'
}

export function DbDiagnostics() {
  const { data, error, isLoading, mutate } = useSWR<ZyHealth>('/api/health', fetchZyJson, {
    refreshInterval: 30_000,
    revalidateOnFocus: true,
  })

  return (
    <main className="min-h-screen bg-background px-5 py-10 text-foreground sm:px-8">
      <div className="mx-auto flex w-full max-w-3xl flex-col gap-6">
        <Link href="/" className="inline-flex w-fit items-center gap-2 text-sm text-muted-foreground hover:text-foreground">
          <ArrowLeft aria-hidden="true" size={16} /> Volver a ZY LOCAL
        </Link>

        <header className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <p className="text-xs font-semibold uppercase tracking-[0.18em] text-primary">ZY CONTROL</p>
            <h1 className="mt-2 text-3xl font-semibold tracking-tight">Diagnóstico de base de datos</h1>
            <p className="mt-2 max-w-xl text-sm leading-6 text-muted-foreground">
              Comprobación real desde el servidor Next.js. No se muestran credenciales ni se ejecutan migraciones automáticamente.
            </p>
          </div>
          <button
            type="button"
            onClick={() => void mutate()}
            disabled={isLoading}
            className="inline-flex min-h-10 items-center gap-2 rounded-lg border border-border bg-card px-3 text-sm hover:bg-accent disabled:opacity-60"
          >
            <RefreshCw aria-hidden="true" size={15} className={isLoading ? 'animate-spin' : ''} />
            Volver a comprobar
          </button>
        </header>

        <section className="rounded-xl border border-border bg-card p-5 sm:p-6" aria-live="polite">
          <div className="flex items-start gap-3">
            {data?.status === 'ok'
              ? <Check aria-hidden="true" className="mt-0.5 text-emerald-400" size={20} />
              : <CircleAlert aria-hidden="true" className="mt-0.5 text-amber-300" size={20} />}
            <div>
              <h2 className="font-medium">{isLoading ? 'Comprobando conexión…' : data?.database === 'connected' ? 'Base de datos conectada' : 'Conexión no verificada'}</h2>
              <p className="mt-1 text-sm leading-6 text-muted-foreground">
                {data?.message ?? error?.message ?? 'Esperando la respuesta del endpoint de diagnóstico.'}
              </p>
            </div>
          </div>

          <dl className="mt-6 grid gap-3 sm:grid-cols-2">
            {checkLabels.map(([key, label]) => {
              const status = data?.checks?.[key]
              const displayStatus = key === 'initialization' && data?.initialization ? data.initialization : status
              return (
                <div key={key} className="flex items-center justify-between gap-3 rounded-lg border border-border bg-background/70 px-4 py-3">
                  <dt className="text-sm text-muted-foreground">{label}</dt>
                  <dd className={`text-right text-sm font-medium ${formatCheck(displayStatus) === 'Verificado' ? 'text-emerald-400' : 'text-amber-300'}`}>
                    {key === 'initialization' && displayStatus === 'pending_owner' ? 'Pendiente de inicializar' : formatCheck(displayStatus)}
                  </dd>
                </div>
              )
            })}
          </dl>

          <div className="mt-5 grid gap-4 rounded-lg border border-border bg-background/70 p-4 text-sm">
            <p><span className="text-muted-foreground">Base configurada:</span> <strong className="font-medium">{data?.configuredDatabase ?? 'Sin comprobar'}</strong></p>
            <p><span className="text-muted-foreground">Base seleccionada:</span> <strong className="font-medium">{data?.databaseName ?? 'No seleccionada'}</strong></p>
            {typeof data?.ownerConfigured === 'boolean' && <p><span className="text-muted-foreground">Correo propietario configurado:</span> <strong className="font-medium">{data.ownerConfigured ? 'Sí' : 'No'}</strong></p>}
            {typeof data?.superAdminExists === 'boolean' && <p><span className="text-muted-foreground">Cuenta SUPER_ADMIN:</span> <strong className="font-medium">{data.superAdminExists ? 'Existe' : 'Aún no existe'}</strong></p>}
            {data?.migrations && <p><span className="text-muted-foreground">Migraciones aplicadas:</span> <strong className="font-medium">{data.migrations.count ?? (data.migrations.status === 'table_missing' ? 'Tabla no existe' : 'Sin comprobar')}</strong></p>}
          </div>

          {data?.migrations?.applied.length ? (
            <p className="mt-4 text-sm text-muted-foreground">Aplicadas: {data.migrations.applied.join(', ')}</p>
          ) : null}
          {data?.migrations?.pending.length ? (
            <p className="mt-2 text-sm text-amber-200">Pendientes: {data.migrations.pending.join(', ')}</p>
          ) : null}
          {data?.tables?.length ? (
            <p className="mt-4 break-words text-sm text-muted-foreground">Tablas existentes ({data.tables.length}): {data.tables.join(', ')}</p>
          ) : null}
          {data?.missingConfigKeys?.length ? (
            <p className="mt-4 rounded-lg border border-amber-400/20 bg-amber-400/5 p-3 text-sm text-amber-100">
              Variables pendientes: {data.missingConfigKeys.join(', ')}. Una contraseña vacía solo es válida cuando la cuenta de XAMPP realmente no tiene contraseña.
            </p>
          ) : null}
          {data?.missingTables?.length ? (
            <p className="mt-4 text-sm text-muted-foreground">Tablas pendientes: {data.missingTables.join(', ')}</p>
          ) : null}
          {data?.missingColumns && Object.keys(data.missingColumns).length ? (
            <p className="mt-2 text-sm text-muted-foreground">
              Columnas pendientes: {Object.entries(data.missingColumns).map(([table, columns]) => `${table} (${columns.join(', ')})`).join('; ')}
            </p>
          ) : null}
          {data?.missingIndexes && Object.keys(data.missingIndexes).length ? (
            <p className="mt-2 break-words text-sm text-muted-foreground">
              Índices pendientes: {Object.entries(data.missingIndexes).map(([table, indexes]) => `${table} (${indexes.join(', ')})`).join('; ')}
            </p>
          ) : null}
          {data?.missingForeignKeys && Object.keys(data.missingForeignKeys).length ? (
            <p className="mt-2 break-words text-sm text-muted-foreground">
              Claves foráneas pendientes: {Object.entries(data.missingForeignKeys).map(([table, keys]) => `${table} (${keys.join(', ')})`).join('; ')}
            </p>
          ) : null}

          {data && <p className="mt-5 border-t border-border pt-4 text-xs text-muted-foreground">
            {typeof data.tableCount === 'number' ? `Tablas encontradas: ${data.tableCount}` : 'Estado comprobado'}{data.checkedAt ? ` · Última comprobación: ${new Date(data.checkedAt).toLocaleString()}` : ''}
          </p>}
        </section>

        <aside className="rounded-xl border border-primary/20 bg-primary/5 p-4 text-sm leading-6 text-muted-foreground">
          Para comprobar la base real, ejecuta Next.js y XAMPP en el mismo PC. La vista previa de v0/Vercel no puede inspeccionar MySQL en Windows; este diagnóstico bloquea conexiones externas y no crea túneles ni abre puertos.
        </aside>
      </div>
    </main>
  )
}
