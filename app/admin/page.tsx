import { headers } from 'next/headers'
import { redirect } from 'next/navigation'
import { auth } from '@/lib/auth'
import { getUserPermissionKeys, hasPermission, isSuperAdmin } from '@/lib/authz'
import { ZyMasterControl } from '@/components/zy-master-control'
import { ZyBootstrapClaim } from '@/components/zy-bootstrap-claim'

export const dynamic = 'force-dynamic'

export default async function AdminPage() {
  let session
  try {
    session = await auth.api.getSession({ headers: await headers() })
  } catch {
    return (
      <main className="grid min-h-screen place-items-center bg-background px-5 text-foreground">
        <section className="max-w-lg rounded-2xl border border-border bg-card p-6">
          <p className="text-xs font-semibold uppercase tracking-[0.18em] text-primary">ZY MASTER CONTROL</p>
          <h1 className="mt-2 text-xl font-semibold">Servicio administrativo no disponible</h1>
          <p className="mt-2 text-sm leading-6 text-muted-foreground">La autenticación o la conexión MySQL no está configurada. Comprueba la conexión del servidor y las migraciones; no se han cargado datos de ejemplo.</p>
          <a href="/diagnostics" className="mt-4 inline-flex text-sm text-primary hover:underline">Abrir diagnóstico de conexión</a>
        </section>
      </main>
    )
  }
  if (!session?.user) redirect('/login?next=%2Fadmin')

  try {
    const allowed = await hasPermission(session.user.id, 'admin.dashboard.read')
    if (!allowed) {
      if (process.env.ZY_MASTER_ADMIN_EMAIL?.trim().toLowerCase() === session.user.email.toLowerCase()) {
        return <ZyBootstrapClaim />
      }
      return (
        <main className="grid min-h-screen place-items-center bg-background px-5 text-foreground">
          <section className="max-w-md rounded-2xl border border-border bg-card p-6 text-center">
            <h1 className="text-xl font-semibold">Acceso denegado</h1>
            <p className="mt-2 text-sm leading-6 text-muted-foreground">Esta cuenta no tiene permisos administrativos para ZY MASTER CONTROL.</p>
            <a href="/" className="mt-4 inline-flex text-sm text-primary hover:underline">Volver a ZY LOCAL</a>
          </section>
        </main>
      )
    }
    const owner = await isSuperAdmin(session.user.id)
    const permissions = await getUserPermissionKeys(session.user.id)
    return <ZyMasterControl adminName={session.user.name || session.user.email} isSuperAdmin={owner} permissions={permissions} />
  } catch {
    return (
      <main className="grid min-h-screen place-items-center bg-background px-5 text-foreground">
        <section className="max-w-lg rounded-2xl border border-border bg-card p-6">
          <h1 className="text-xl font-semibold">No se pudo validar el acceso</h1>
          <p className="mt-2 text-sm leading-6 text-muted-foreground">La base de datos administrativa no responde o necesita las migraciones nuevas. El panel permanece bloqueado hasta que la validación del servidor finalice.</p>
          <a href="/diagnostics" className="mt-4 inline-flex text-sm text-primary hover:underline">Abrir diagnóstico de conexión</a>
        </section>
      </main>
    )
  }
}
