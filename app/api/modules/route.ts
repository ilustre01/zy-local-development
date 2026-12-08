import { NextResponse } from 'next/server'
import { getDatabasePool } from '@/lib/db'
import type { ZyRow } from '@/lib/db-types'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

export async function GET() {
  try {
    const [rows] = await getDatabasePool().execute<ZyRow[]>(
      'SELECT slug, name, description, is_enabled FROM modules WHERE is_enabled = 1 ORDER BY sort_order ASC, id ASC',
    )
    return NextResponse.json({ data: rows }, { headers: { 'Cache-Control': 'no-store' } })
  } catch {
    return NextResponse.json(
      { error: 'No se pudo leer el catálogo local de módulos.' },
      { status: 503, headers: { 'Cache-Control': 'no-store' } },
    )
  }
}
