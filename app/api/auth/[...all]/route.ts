import { toNextJsHandler } from 'better-auth/next-js'
import { NextRequest, NextResponse } from 'next/server'
import { auth } from '@/lib/auth'

export const runtime = 'nodejs'

const handlers = toNextJsHandler(auth)
type AuthRouteHandler = (request: NextRequest) => Promise<Response>

async function handleAuthRequest(request: NextRequest, method: string, handler: AuthRouteHandler) {
  try {
    const response = await handler(request)
    if (response.status >= 500) {
      const body = await response.clone().json().catch(() => ({})) as { code?: unknown }
      const code = typeof body.code === 'string' ? body.code : 'unknown'
      console.error('[auth-api] Better Auth request failed.', {
        method,
        status: response.status,
        code,
      })
    }
    return response
  } catch (error) {
    const code = error && typeof error === 'object' && 'code' in error && typeof error.code === 'string'
      ? error.code
      : 'unknown'
    console.error('[auth-api] Unexpected Better Auth failure.', { method, code })
    return NextResponse.json(
      { code: 'AUTH_SERVICE_UNAVAILABLE', message: 'El servicio de autenticación no está disponible.' },
      { status: 503, headers: { 'Cache-Control': 'no-store' } },
    )
  }
}

export function GET(request: NextRequest) {
  return handleAuthRequest(request, 'GET', handlers.GET)
}

export function POST(request: NextRequest) {
  return handleAuthRequest(request, 'POST', handlers.POST)
}
