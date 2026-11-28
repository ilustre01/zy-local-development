'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { ShieldCheck } from 'lucide-react'

export function ZyBootstrapClaim() {
  const router = useRouter()
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  const claim = async () => {
    setBusy(true)
    setError('')
    try {
      const response = await fetch('/api/admin/bootstrap', {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: '{}',
      })
      const body = await response.json().catch(() => ({}))
      if (!response.ok) throw new Error(body.error ?? 'No se pudo reclamar la propiedad.')
      router.replace('/admin')
      router.refresh()
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'No se pudo reclamar la propiedad.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <main className="grid min-h-screen place-items-center bg-background px-5 text-foreground">
      <section className="max-w-lg rounded-2xl border border-border bg-card p-6 sm:p-8">
        <span className="grid size-10 place-items-center rounded-xl bg-primary/15 text-primary"><ShieldCheck aria-hidden="true" size={20} /></span>
        <h1 className="mt-4 text-xl font-semibold">Reclamar control principal</h1>
        <p className="mt-2 text-sm leading-6 text-muted-foreground">Esta sesión coincide con el correo de propietario configurado. La operación solo está disponible mientras no se haya asignado SUPER_ADMIN y se cerrará de forma atómica.</p>
        {error && <p className="mt-4 rounded-lg border border-rose-400/30 bg-rose-400/5 p-3 text-sm text-rose-200" role="alert">{error}</p>}
        <button type="button" disabled={busy} onClick={() => void claim()} className="mt-5 rounded-lg bg-primary px-4 py-2.5 text-sm font-semibold text-primary-foreground disabled:opacity-60">{busy ? 'Validando…' : 'Reclamar SUPER_ADMIN'}</button>
      </section>
    </main>
  )
}
