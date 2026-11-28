'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { LockKeyhole, ShieldCheck } from 'lucide-react'
import { authClient } from '@/lib/auth-client'

export function ZyAuthForm() {
  const router = useRouter()
  const [mode, setMode] = useState<'sign-in' | 'sign-up'>('sign-in')
  const [name, setName] = useState('')
  const [username, setUsername] = useState('')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  const submit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    setBusy(true)
    setError('')
    try {
      const result = mode === 'sign-in'
        ? await authClient.signIn.email({ email, password })
        : await authClient.signUp.email({ name, username, email, password })
      if (result.error) throw new Error('No se pudo validar la cuenta. Revisa los datos e inténtalo nuevamente.')
      router.replace('/admin')
      router.refresh()
    } catch {
      setError('No se pudo validar la cuenta. Revisa los datos e inténtalo nuevamente.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <main className="grid min-h-screen place-items-center bg-background px-4 py-10 text-foreground">
      <section className="w-full max-w-md rounded-2xl border border-border bg-card p-6 shadow-2xl shadow-black/20 sm:p-8">
        <a href="/" className="inline-flex items-center gap-3 text-foreground"><span className="grid size-10 place-items-center rounded-xl bg-primary/15 text-primary"><ShieldCheck aria-hidden="true" size={20} /></span><span><strong className="block text-sm tracking-wide">ZY LOCAL</strong><small className="text-[10px] uppercase tracking-[0.18em] text-muted-foreground">Acceso protegido</small></span></a>
        <div className="mt-8"><p className="text-xs font-semibold uppercase tracking-[0.18em] text-primary">ZY MASTER CONTROL</p><h1 className="mt-2 text-2xl font-semibold">{mode === 'sign-in' ? 'Iniciar sesión' : 'Crear cuenta'}</h1><p className="mt-2 text-sm leading-6 text-muted-foreground">Las credenciales se verifican en el servidor; no se guardan en el navegador.</p></div>
        <form onSubmit={submit} className="mt-6 grid gap-4">
          {mode === 'sign-up' && <>
            <label className="grid gap-1.5 text-sm font-medium">Nombre<input className="h-11 rounded-lg border border-border bg-background px-3 outline-none focus:ring-2 focus:ring-ring" value={name} onChange={(event) => setName(event.target.value)} autoComplete="name" required maxLength={100} /></label>
            <label className="grid gap-1.5 text-sm font-medium">Nombre de usuario<input className="h-11 rounded-lg border border-border bg-background px-3 outline-none focus:ring-2 focus:ring-ring" value={username} onChange={(event) => setUsername(event.target.value)} autoComplete="username" required minLength={3} maxLength={32} pattern="[A-Za-z0-9._-]+" /></label>
          </>}
          <label className="grid gap-1.5 text-sm font-medium">Correo electrónico<input type="email" className="h-11 rounded-lg border border-border bg-background px-3 outline-none focus:ring-2 focus:ring-ring" value={email} onChange={(event) => setEmail(event.target.value)} autoComplete="email" required maxLength={190} /></label>
          <label className="grid gap-1.5 text-sm font-medium">Contraseña<input type="password" className="h-11 rounded-lg border border-border bg-background px-3 outline-none focus:ring-2 focus:ring-ring" value={password} onChange={(event) => setPassword(event.target.value)} autoComplete={mode === 'sign-in' ? 'current-password' : 'new-password'} required minLength={12} maxLength={128} /></label>
          {error && <p className="rounded-lg border border-rose-400/30 bg-rose-400/5 p-3 text-sm text-rose-200" role="alert">{error}</p>}
          {mode === 'sign-up' && <p className="text-xs leading-5 text-muted-foreground">Solo el correo configurado por el propietario en ZY_MASTER_ADMIN_EMAIL puede reclamar SUPER_ADMIN. Las demás cuentas se registran como usuarios.</p>}
          <button type="submit" disabled={busy} className="mt-1 inline-flex h-11 items-center justify-center gap-2 rounded-lg bg-primary px-4 font-semibold text-primary-foreground disabled:opacity-60"><LockKeyhole aria-hidden="true" size={15} />{busy ? 'Verificando…' : mode === 'sign-in' ? 'Entrar' : 'Crear cuenta'}</button>
        </form>
        <button type="button" className="mt-5 w-full text-sm text-muted-foreground hover:text-foreground" onClick={() => { setMode(mode === 'sign-in' ? 'sign-up' : 'sign-in'); setError('') }}>{mode === 'sign-in' ? '¿Primera instalación? Crear la cuenta inicial' : '¿Ya tienes cuenta? Iniciar sesión'}</button>
        <p className="mt-6 border-t border-border pt-4 text-xs leading-5 text-muted-foreground">No compartas tu contraseña. El acceso administrativo se valida de nuevo en cada ruta protegida.</p>
      </section>
    </main>
  )
}
