import 'server-only'
import { createPool, type Pool } from 'mysql2/promise'

export type DatabaseConfig = {
  host: string
  port: number
  user: string
  password: string
  database: string
}

export class DatabaseConfigurationError extends Error {
  constructor(readonly missingKeys: string[]) {
    super('Database configuration is incomplete.')
    this.name = 'DatabaseConfigurationError'
  }
}

type GlobalWithPool = typeof globalThis & { zyLocalMysqlPool?: Pool }

export function getDatabaseConfig(): DatabaseConfig {
  const missingKeys: string[] = []
  const host = process.env.DB_HOST?.trim()
  const user = process.env.DB_USER?.trim()
  const database = process.env.DB_NAME?.trim()
  const portValue = process.env.DB_PORT?.trim() || '3306'

  if (!host) missingKeys.push('DB_HOST')
  if (!user) missingKeys.push('DB_USER')
  if (!database) missingKeys.push('DB_NAME')
  if (!Object.prototype.hasOwnProperty.call(process.env, 'DB_PASSWORD')) {
    missingKeys.push('DB_PASSWORD')
  }
  if (!/^\d+$/.test(portValue) || Number(portValue) < 1 || Number(portValue) > 65535) {
    missingKeys.push('DB_PORT')
  }

  if (missingKeys.length > 0) {
    throw new DatabaseConfigurationError(missingKeys)
  }

  return {
    host: host!,
    port: Number(portValue),
    user: user!,
    password: process.env.DB_PASSWORD!,
    database: database!,
  }
}

export function getDatabasePool(): Pool {
  const config = getDatabaseConfig()
  const globalWithPool = globalThis as GlobalWithPool

  if (!globalWithPool.zyLocalMysqlPool) {
    globalWithPool.zyLocalMysqlPool = createPool({
      ...config,
      waitForConnections: true,
      connectionLimit: 10,
      maxIdle: 5,
      idleTimeout: 60_000,
      queueLimit: 0,
      enableKeepAlive: true,
      keepAliveInitialDelay: 0,
      connectTimeout: 5_000,
      charset: 'utf8mb4',
      timezone: 'Z',
      multipleStatements: false,
    })
  }

  return globalWithPool.zyLocalMysqlPool
}
