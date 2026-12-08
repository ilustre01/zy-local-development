import { spawn } from 'node:child_process'
import { existsSync, mkdtempSync, rmSync } from 'node:fs'
import { DatabaseSync } from 'node:sqlite'
import net from 'node:net'
import os from 'node:os'
import path from 'node:path'
import crypto from 'node:crypto'

const root = process.cwd()
const standaloneDirectory = path.join(root, '.next', 'standalone')
const serverFile = path.join(standaloneDirectory, 'server.js')
const nextPackage = path.join(standaloneDirectory, 'node_modules', 'next', 'package.json')
const staticDirectory = path.join(root, '.next', 'static')
const publicDirectory = path.join(root, 'public')

for (const [label, file] of [
  ['servidor Next.js standalone', serverFile],
  ['dependencias Next.js empaquetadas', nextPackage],
  ['recursos estáticos de Next.js', staticDirectory],
  ['carpeta public', publicDirectory],
]) {
  if (!existsSync(file)) throw new Error('Falta ' + label + ': ' + file)
}

async function getAvailablePort() {
  const probe = net.createServer()
  await new Promise((resolve, reject) => {
    probe.once('error', reject)
    probe.listen(0, '127.0.0.1', resolve)
  })
  const address = probe.address()
  if (!address || typeof address === 'string') {
    await new Promise((resolve) => probe.close(resolve))
    throw new Error('No se pudo reservar un puerto para la prueba.')
  }
  await new Promise((resolve, reject) => {
    probe.close((error) => (error ? reject(error) : resolve()))
  })
  return address.port
}

const port = await getAvailablePort()
const temporaryDataDirectory = mkdtempSync(path.join(os.tmpdir(), 'zy-local-smoke-'))
const authSecret = crypto.randomBytes(48).toString('base64url')
const child = spawn(process.execPath, [serverFile], {
  cwd: standaloneDirectory,
  env: {
    NODE_ENV: 'production',
    NEXT_TELEMETRY_DISABLED: '1',
    HOSTNAME: '127.0.0.1',
    PORT: String(port),
    BETTER_AUTH_URL: 'http://127.0.0.1:' + port,
    BETTER_AUTH_SECRET: authSecret,
    ZY_LOCAL_DATA_DIR: temporaryDataDirectory,
    ZY_LOCAL_RUNTIME: 'smoke-test',
  },
  windowsHide: true,
  stdio: 'ignore',
})

let serverStarted = false
let lastError = 'El servidor todavía no responde.'
const baseUrl = 'http://127.0.0.1:' + port
const deadline = Date.now() + 60000

async function getJson(url) {
  const response = await fetch(url, {
    cache: 'no-store',
    signal: AbortSignal.timeout(5000),
  })
  const payload = await response.json().catch(() => null)
  if (!response.ok) throw new Error('HTTP ' + response.status + ' en ' + url)
  return payload
}

async function signUp(name, username, email) {
  const response = await fetch(baseUrl + '/api/auth/sign-up/email', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json', Origin: baseUrl, Referer: baseUrl + '/login' },
    body: JSON.stringify({
      name,
      username,
      email,
      password: 'ZyLocal-Smoke-Test-2026!',
    }),
    signal: AbortSignal.timeout(10000),
  })
  const payload = await response.json().catch(() => null)
  if (!response.ok || payload?.error) {
    throw new Error('El registro de prueba no se pudo completar (' + response.status + '): ' + JSON.stringify(payload))
  }
  const sessionCookie = response.headers.getSetCookie()
    .map((header) => header.split(';', 1)[0])
    .find((cookie) => /^(?:__Secure-)?better-auth\.session_token=/.test(cookie))
  if (!sessionCookie) throw new Error('El registro inicial no devolvió la cookie de sesión necesaria para probar el panel.')
  return sessionCookie
}

try {
  while (Date.now() < deadline) {
    if (child.exitCode !== null) {
      throw new Error('El servidor terminó con código ' + child.exitCode + ' antes de responder.')
    }
    try {
      const response = await fetch(baseUrl + '/', {
        cache: 'no-store',
        signal: AbortSignal.timeout(2000),
      })
      const html = await response.text()
      if (!response.ok) lastError = 'HTTP ' + response.status
      else if (!html.includes('ZY LOCAL')) throw new Error('La página principal no contiene la marca esperada «ZY LOCAL».')
      else {
        serverStarted = true
        break
      }
    } catch (error) {
      if (error instanceof Error && error.message.includes('marca esperada')) throw error
      lastError = error instanceof Error ? error.message : String(error)
    }
    await new Promise((resolve) => setTimeout(resolve, 300))
  }

  if (!serverStarted) throw new Error('El servidor standalone no respondió: ' + lastError)

  const protectedResponse = await fetch(baseUrl + '/api/admin/overview', { cache: 'no-store' })
  if (protectedResponse.status !== 401) {
    throw new Error('El panel administrativo no protegió una petición sin sesión (HTTP ' + protectedResponse.status + ').')
  }

  const health = await getJson(baseUrl + '/api/health')
  if (health.database !== 'connected') {
    throw new Error('La base SQLite no se inicializó correctamente: ' + String(health.message ?? health.database))
  }

  const runtime = health.runtime
  if (!runtime
    || runtime.host !== '127.0.0.1'
    || runtime.port !== port
    || runtime.loopbackOnly !== true
    || runtime.controller !== 'smoke-test'
    || !Number.isSafeInteger(runtime.processId)
    || runtime.processId <= 0
    || !Number.isSafeInteger(runtime.uptimeSeconds)
    || runtime.uptimeSeconds < 0) {
    throw new Error('El diagnóstico del servidor local no coincide con el proceso de prueba: ' + JSON.stringify(runtime))
  }
  if (!Array.isArray(health.tables) || !health.tables.includes('user') || !health.tables.includes('auth_user_roles')) {
    throw new Error('El esquema SQLite de autenticación no se creó correctamente.')
  }

  const modules = await getJson(baseUrl + '/api/modules')
  if (!Array.isArray(modules.data) || modules.data.length < 5) {
    throw new Error('El catálogo de módulos locales no se inicializó correctamente.')
  }

  const testSuffix = crypto.randomBytes(4).toString('hex')
  const firstEmail = 'zy-local-owner-' + testSuffix + '@example.test'
  const secondEmail = 'zy-local-user-' + testSuffix + '@example.test'
  const ownerCookie = await signUp('ZY Local Smoke Owner', 'zyowner' + testSuffix, firstEmail)
  const userCookie = await signUp('ZY Local Smoke User', 'zyuser' + testSuffix, secondEmail)

  const databaseFile = path.join(temporaryDataDirectory, 'zy-local.sqlite')
  if (!existsSync(databaseFile)) throw new Error('No se creó el archivo de base de datos SQLite.')

  const db = new DatabaseSync(databaseFile)
  try {
    const roles = db.prepare(
      'SELECT u.email, r.name AS role FROM "user" u JOIN auth_user_roles ur ON ur.user_id = u.id JOIN roles r ON r.id = ur.role_id WHERE u.email IN (?, ?) ORDER BY u.email',
    ).all(firstEmail, secondEmail)
    const ownerRole = roles.find((row) => row.email === firstEmail)?.role
    const normalRole = roles.find((row) => row.email === secondEmail)?.role
    if (ownerRole !== 'SUPER_ADMIN') {
      throw new Error('La primera cuenta local no recibió el rol SUPER_ADMIN.')
    }
    if (normalRole !== 'USER') {
      throw new Error('La segunda cuenta no recibió el rol USER.')
    }
  } finally {
    db.close()
  }

  const verifiedHealth = await getJson(baseUrl + '/api/health')
  if (verifiedHealth.superAdminExists !== true) {
    throw new Error('El diagnóstico local no detectó la cuenta SUPER_ADMIN creada.')
  }

  const userBackupAttempt = await fetch(baseUrl + '/api/admin/backups', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json', Origin: baseUrl, Cookie: userCookie },
    body: JSON.stringify({ action: 'create' }),
    signal: AbortSignal.timeout(10000),
  })
  if (userBackupAttempt.status !== 403) {
    throw new Error('Una cuenta USER pudo acceder a la creación de respaldos (HTTP ' + userBackupAttempt.status + ').')
  }

  const backupHeaders = { 'Content-Type': 'application/json', Accept: 'application/json', Origin: baseUrl, Cookie: ownerCookie }
  const backupCreateResponse = await fetch(baseUrl + '/api/admin/backups', {
    method: 'POST',
    headers: backupHeaders,
    body: JSON.stringify({ action: 'create' }),
    signal: AbortSignal.timeout(20000),
  })
  const backupCreatePayload = await backupCreateResponse.json().catch(() => null)
  if (backupCreateResponse.status !== 201 || !backupCreatePayload?.data?.fileName) {
    throw new Error('No se pudo crear la copia de prueba (' + backupCreateResponse.status + '): ' + JSON.stringify(backupCreatePayload))
  }
  if (backupCreatePayload.data.integrity !== 'ok' || !/^[a-f0-9]{64}$/.test(backupCreatePayload.data.sha256 ?? '')) {
    throw new Error('La copia recién creada no devolvió un resultado íntegro y SHA-256 válido.')
  }

  const backupVerifyResponse = await fetch(baseUrl + '/api/admin/backups', {
    method: 'POST',
    headers: backupHeaders,
    body: JSON.stringify({ action: 'verify', fileName: backupCreatePayload.data.fileName }),
    signal: AbortSignal.timeout(20000),
  })
  const backupVerifyPayload = await backupVerifyResponse.json().catch(() => null)
  if (!backupVerifyResponse.ok || backupVerifyPayload?.data?.verified !== true) {
    throw new Error('La verificación de la copia falló (' + backupVerifyResponse.status + '): ' + JSON.stringify(backupVerifyPayload))
  }

  const backupListResponse = await fetch(baseUrl + '/api/admin/backups', {
    headers: { Accept: 'application/json', Cookie: ownerCookie },
    signal: AbortSignal.timeout(10000),
  })
  const backupListPayload = await backupListResponse.json().catch(() => null)
  if (!backupListResponse.ok || !backupListPayload?.data?.backups?.some((item) => item.fileName === backupCreatePayload.data.fileName)) {
    throw new Error('La copia creada no apareció en el inventario local.')
  }

  const userAgentControl = await fetch(baseUrl + '/api/admin/services/control', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json', Origin: baseUrl, Cookie: userCookie },
    body: JSON.stringify({ action: 'restart-core' }),
  })
  if (userAgentControl.status !== 403) {
    throw new Error('Una cuenta USER pudo solicitar el control del agente local (HTTP ' + userAgentControl.status + ').')
  }

  const ownerAgentControl = await fetch(baseUrl + '/api/admin/services/control', {
    method: 'POST',
    headers: backupHeaders,
    body: JSON.stringify({ action: 'restart-core' }),
  })
  if (ownerAgentControl.status !== 503) {
    throw new Error('Un runtime sin agente Electron aceptó una orden de control (HTTP ' + ownerAgentControl.status + ').')
  }

  const serviceInventoryResponse = await fetch(baseUrl + '/api/admin/services', {
    headers: { Accept: 'application/json', Cookie: ownerCookie },
  })
  const serviceInventory = await serviceInventoryResponse.json().catch(() => null)
  if (!serviceInventoryResponse.ok || serviceInventory?.actions?.restartCore !== false || serviceInventory?.agent?.online !== false) {
    throw new Error('El inventario de servicios no mantuvo el control bloqueado sin un agente Electron activo.')
  }

  console.log('Control del agente: USER bloqueado (403) y runtime sin Electron bloqueado (503).')
  console.log('Verificación correcta: Next.js, SQLite, roles y autenticación se inicializaron.')
  console.log('Copia SQLite: creada, inventariada y verificada mediante PRAGMA quick_check + SHA-256.')
  console.log('Tablas SQLite: ' + health.tableCount)
  console.log('Módulos activos: ' + modules.data.length)
  console.log('Runtime verificado: 127.0.0.1:' + runtime.port + ' · PID ' + runtime.processId)
} finally {
  if (child.exitCode === null && !child.killed) {
    child.kill()
    await new Promise((resolve) => {
      const timeout = setTimeout(resolve, 2500)
      child.once('exit', () => {
        clearTimeout(timeout)
        resolve()
      })
    })
  }
  rmSync(temporaryDataDirectory, { recursive: true, force: true })
}
