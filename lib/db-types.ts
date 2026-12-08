export type RowDataPacket = Record<string, unknown>
export type ZyRow = Record<string, any>

export interface ResultSetHeader {
  affectedRows: number
  insertId: number
  changes: number
  lastInsertRowid: number
}

export interface PoolConnection {
  execute<T = any>(sql: string, values?: unknown[]): Promise<[T, ResultSetHeader]>
  beginTransaction(): Promise<void>
  commit(): Promise<void>
  rollback(): Promise<void>
  release(): void
}
