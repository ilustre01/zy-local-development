import type { RowDataPacket } from 'mysql2/promise'
import { NextResponse } from 'next/server'
import { getDatabasePool } from '@/lib/db'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

type ModuleRow = RowDataPacket & {
  slug: string
  name: string
  description: string | null
  is_enabled: number
}

export async function GET() {
  try {
    const [rows] = await getDatabasePool().execute<ModuleRow[]>(
      'SELECT slug, name, description, is_enabled FROM modules WHERE is_enabled = ? ORDER BY sort_order ASC, id ASC',
      [1],
    )
    return NextResponse.json({ data: rows }, { headers: { 'Cache-Control': 'no-store' } })
  } catch {
    return NextResponse.json(
      { error: 'No se pudo leer el catálogo de módulos desde la base de datos.' },
      { status: 503, headers: { 'Cache-Control': 'no-store' } },
    )
  }
}
