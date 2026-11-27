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
] as const

function formatCheck(value: string | undefined) {
  if (value === 'connected' || value === 'exists' || value === 'passed' || value === 'ready') return 'Verificado'
  if (value === 'not_checked') return 'Sin comprobar'
  if (value === 'missing' || value === 'unreachable' || value === 'failed' || value === 'incomplete') return 'Revisar'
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
              return (
                <div key={key} className="flex items-center justify-between gap-3 rounded-lg border border-border bg-background/70 px-4 py-3">
                  <dt className="text-sm text-muted-foreground">{label}</dt>
                  <dd className={`text-sm font-medium ${formatCheck(status) === 'Verificado' ? 'text-emerald-400' : 'text-amber-300'}`}>
                    {formatCheck(status)}
                  </dd>
                </div>
              )
            })}
          </dl>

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

          {data && <p className="mt-5 border-t border-border pt-4 text-xs text-muted-foreground">
            {typeof data.tableCount === 'number' ? `Tablas encontradas: ${data.tableCount}` : 'Estado comprobado'}{data.checkedAt ? ` · Última comprobación: ${new Date(data.checkedAt).toLocaleString()}` : ''}
          </p>}
        </section>

        <aside className="rounded-xl border border-primary/20 bg-primary/5 p-4 text-sm leading-6 text-muted-foreground">
          El servidor Next.js debe poder alcanzar el equipo donde corre XAMPP. Si Next.js se ejecuta en v0/Vercel, `127.0.0.1` apunta al servidor remoto, no a tu PC con Windows; la conexión local debe probarse ejecutando Next.js en el mismo PC o configurando una red privada segura.
        </aside>
      </div>
    </main>
  )
}
