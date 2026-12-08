import { spawn } from 'node:child_process'
import { existsSync } from 'node:fs'
import net from 'node:net'
import path from 'node:path'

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
  if (!existsSync(file)) {
    throw new Error(\`Falta \${label}: \${file}\`)
  }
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
const child = spawn(process.execPath, [serverFile], {
  cwd: standaloneDirectory,
  env: {
    ...process.env,
    NODE_ENV: 'production',
    NEXT_TELEMETRY_DISABLED: '1',
    HOSTNAME: '127.0.0.1',
    PORT: String(port),
  },
  windowsHide: true,
  stdio: 'ignore',
})

let ready = false
let lastError = 'El servidor todavía no responde.'
const deadline = Date.now() + 60000

try {
  while (Date.now() < deadline) {
    if (child.exitCode !== null) {
      throw new Error(\`El servidor terminó con código \${child.exitCode} antes de responder.\`)
    }

    try {
      const response = await fetch(\`http://127.0.0.1:\${port}/\`, {
        cache: 'no-store',
        signal: AbortSignal.timeout(2000),
      })
      const html = await response.text()
      if (!response.ok) {
        lastError = \`HTTP \${response.status}\`
      } else if (!html.includes('ZY LOCAL')) {
        throw new Error('La página principal no contiene la marca esperada «ZY LOCAL».')
      } else {
        ready = true
        break
      }
    } catch (error) {
      if (error instanceof Error && error.message.includes('marca esperada')) throw error
      lastError = error instanceof Error ? error.message : String(error)
    }

    await new Promise((resolve) => setTimeout(resolve, 300))
  }

  if (!ready) {
    throw new Error(\`El servidor standalone no respondió dentro del tiempo permitido: \${lastError}\`)
  }

  console.log('Verificación correcta: el servidor standalone inició y entregó la página principal ZY LOCAL.')
} finally {
  if (child.exitCode === null && !child.killed) child.kill()
}
