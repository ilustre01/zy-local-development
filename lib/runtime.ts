import 'server-only'

const loopbackHosts = new Set(['127.0.0.1', 'localhost', '::1', '[::1]'])

export function getLocalRuntimeDiagnostics() {
  const host = process.env.HOSTNAME?.trim() || 'unknown'
  const rawPort = Number(process.env.PORT)
  const port = Number.isInteger(rawPort) && rawPort > 0 && rawPort <= 65535 ? rawPort : null
  const rawController = process.env.ZY_LOCAL_RUNTIME?.trim()

  const controller = rawController === 'electron'
    ? 'electron'
    : rawController === 'smoke-test'
      ? 'smoke-test'
      : 'node'

  return {
    status: 'running' as const,
    processId: process.pid,
    uptimeSeconds: Math.max(0, Math.floor(process.uptime())),
    host,
    port,
    loopbackOnly: loopbackHosts.has(host.toLowerCase()),
    controller,
  }
}
