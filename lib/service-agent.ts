import 'server-only'

import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import serviceAgentProtocol from '@/electron/service-agent-protocol.cjs'
import { getDatabaseFilePath } from '@/lib/db'

const HEARTBEAT_MAX_AGE_MS = 7000

export type ServiceAgentCommandStatus = {
  id: string
  action: 'restart-core'
  status: 'running' | 'success' | 'failed'
  completedAt: string | null
  message: string | null
}

export type ServiceAgentSnapshot = {
  online: boolean
  controller: 'electron' | 'unavailable'
  heartbeatAt: string | null
  processId: number | null
  coreServerRunning: boolean
  capabilities: string[]
  lastCommand: ServiceAgentCommandStatus | null
}

function getServiceAgentDirectory() {
  return join(dirname(getDatabaseFilePath()), 'agent')
}

export async function readServiceAgentSnapshot(): Promise<ServiceAgentSnapshot> {
  try {
    const content = await readFile(join(getServiceAgentDirectory(), 'status.json'), 'utf8')
    const value: unknown = JSON.parse(content)
    if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('Invalid agent status')
    const status = value as Record<string, unknown>
    const heartbeatAt = typeof status.heartbeatAt === 'string' ? status.heartbeatAt : null
    const heartbeatTime = heartbeatAt ? Date.parse(heartbeatAt) : Number.NaN
    const heartbeatFresh = Number.isFinite(heartbeatTime)
      && Date.now() - heartbeatTime >= -30000
      && Date.now() - heartbeatTime <= HEARTBEAT_MAX_AGE_MS
    const capabilities = Array.isArray(status.capabilities)
      ? status.capabilities.filter((item): item is string => item === 'restart-core')
      : []
    const rawCommand = status.lastCommand
    let lastCommand: ServiceAgentCommandStatus | null = null
    if (rawCommand && typeof rawCommand === 'object' && !Array.isArray(rawCommand)) {
      const command = rawCommand as Record<string, unknown>
      if (
        typeof command.id === 'string' &&
        command.action === 'restart-core' &&
        (command.status === 'running' || command.status === 'success' || command.status === 'failed')
      ) {
        lastCommand = {
          id: command.id,
          action: 'restart-core',
          status: command.status,
          completedAt: typeof command.completedAt === 'string' ? command.completedAt : null,
          message: typeof command.message === 'string' ? command.message.slice(0, 240) : null,
        }
      }
    }

    const processId = Number(status.processId)
    return {
      online: status.version === 1 && status.online === true && status.controller === 'electron' && heartbeatFresh,
      controller: status.controller === 'electron' ? 'electron' : 'unavailable',
      heartbeatAt: heartbeatAt && Number.isFinite(heartbeatTime) ? heartbeatAt : null,
      processId: Number.isSafeInteger(processId) && processId > 0 ? processId : null,
      coreServerRunning: status.coreServerRunning === true,
      capabilities,
      lastCommand,
    }
  } catch {
    return {
      online: false,
      controller: 'unavailable',
      heartbeatAt: null,
      processId: null,
      coreServerRunning: false,
      capabilities: [],
      lastCommand: null,
    }
  }
}

export async function queueCoreServerRestart(actorUserId: string) {
  const secret = process.env.BETTER_AUTH_SECRET
  if (!secret || secret.length < 32) throw new Error('El secreto del agente local no está disponible.')

  const command = serviceAgentProtocol.createSignedServiceAgentCommand(actorUserId, secret)
  const directory = join(getServiceAgentDirectory(), 'commands')
  const destination = join(directory, command.id + '.json')
  const temporary = destination + '.tmp'

  await mkdir(directory, { recursive: true, mode: 0o700 })
  try {
    await writeFile(temporary, JSON.stringify(command), { encoding: 'utf8', flag: 'wx', mode: 0o600 })
    await rename(temporary, destination)
  } catch (error) {
    await rm(temporary, { force: true }).catch(() => undefined)
    throw error
  }

  return {
    commandId: command.id,
    expiresAt: new Date(command.expiresAt).toISOString(),
  }
}
