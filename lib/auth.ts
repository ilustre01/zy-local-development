import 'server-only'

import { betterAuth } from 'better-auth'
import { APIError } from 'better-auth/api'
import { username } from 'better-auth/plugins'
import { getDatabasePool, getSQLiteDatabase } from '@/lib/db'

const pool = getDatabasePool()
const database = getSQLiteDatabase()
const localOrigin = process.env.BETTER_AUTH_URL?.trim() || 'http://127.0.0.1:3000'

export const auth = betterAuth({
  appName: 'ZY LOCAL',
  database,
  baseURL: localOrigin,
  secret: process.env.BETTER_AUTH_SECRET || (
    process.env.NODE_ENV === 'development'
      ? 'zy-local-development-secret-change-before-packaging-0001'
      : process.env.NEXT_PHASE === 'phase-production-build'
        ? 'zy-local-build-only-secret-never-used-at-runtime-2026-12'
        : undefined
  ),
  emailAndPassword: {
    enabled: true,
    autoSignIn: true,
    minPasswordLength: 12,
    requireEmailVerification: false,
  },
  plugins: [username({ displayUsername: false })],
  trustedOrigins: [localOrigin],
  session: { expiresIn: 60 * 60 * 24 * 14, updateAge: 60 * 60 * 12 },
  advanced: { database: { generateId: 'uuid' } },
  databaseHooks: {
    user: {
      delete: {
        before: async (user) => {
          const [rows] = await pool.execute(
            "SELECT 1 AS protected FROM auth_user_roles ur JOIN roles r ON r.id = ur.role_id WHERE ur.user_id = ? AND r.name = 'SUPER_ADMIN' LIMIT 1",
            [user.id],
          )
          return rows.length === 0
        },
      },
      create: {
        before: async (user) => {
          if (!user.email?.trim() || !user.name?.trim()) {
            throw new APIError('BAD_REQUEST', {
              code: 'INVALID_PROFILE',
              message: 'El nombre y el correo son obligatorios.',
            })
          }
          return { data: user }
        },
        after: async (user) => {
          const connection = await pool.getConnection()
          try {
            await connection.beginTransaction()
            const [bootstrapRows] = await connection.execute(
              'SELECT initialized FROM auth_bootstrap WHERE singleton_id = 1',
            )
            const [owners] = await connection.execute(
              "SELECT ur.user_id FROM auth_user_roles ur JOIN roles r ON r.id = ur.role_id WHERE r.name = 'SUPER_ADMIN' LIMIT 1",
            )
            const initialized = Boolean((bootstrapRows as Array<{ initialized: number }>)[0]?.initialized)
            const firstOwner = !initialized && owners.length === 0
            const roleName = firstOwner ? 'SUPER_ADMIN' : 'USER'
            const [assignment] = await connection.execute(
              'INSERT OR IGNORE INTO auth_user_roles (user_id, role_id) SELECT ?, id FROM roles WHERE name = ?',
              [user.id, roleName],
            )
            if (assignment.affectedRows !== 1) throw new Error('No se pudo asignar el rol inicial.')
            await connection.execute(
              "INSERT INTO admin_user_controls (user_id, status) VALUES (?, 'active') ON CONFLICT(user_id) DO NOTHING",
              [user.id],
            )
            await connection.execute(
              "INSERT INTO admin_audit_logs (actor_user_id, actor_email, action, entity_type, entity_id, details) VALUES (?, ?, 'account.created', 'user', ?, ?)",
              [user.id, user.email, user.id, JSON.stringify({ initialRole: roleName })],
            )
            if (firstOwner) {
              await connection.execute('UPDATE auth_bootstrap SET initialized = 1 WHERE singleton_id = 1')
            }
            await connection.commit()
          } catch (error) {
            await connection.rollback().catch(() => undefined)
            const code = error && typeof error === 'object' && 'code' in error ? String(error.code) : 'unknown'
            console.error('[auth] Local account setup failed.', { code })
            throw new APIError('SERVICE_UNAVAILABLE', {
              code: 'ACCOUNT_SETUP_FAILED',
              message: 'No se pudo completar la configuración de la cuenta local.',
            })
          } finally {
            connection.release()
          }
        },
      },
    },
    session: {
      create: {
        before: async (session) => {
          const [rows] = await pool.execute(
            'SELECT status FROM admin_user_controls WHERE user_id = ? LIMIT 1',
            [session.userId],
          )
          if ((rows as Array<{ status: string }>)[0]?.status === 'suspended') return false
        },
        after: async (session) => {
          const [users] = await pool.execute('SELECT email FROM "user" WHERE id = ? LIMIT 1', [session.userId])
          await pool.execute(
            "INSERT INTO admin_audit_logs (actor_user_id, actor_email, action, entity_type, entity_id) VALUES (?, ?, 'auth.session.created', 'session', ?)",
            [session.userId, (users as Array<{ email: string }>)[0]?.email ?? null, session.id],
          )
        },
      },
      delete: {
        after: async (session) => {
          const [users] = await pool.execute('SELECT email FROM "user" WHERE id = ? LIMIT 1', [session.userId])
          await pool.execute(
            "INSERT INTO admin_audit_logs (actor_user_id, actor_email, action, entity_type, entity_id) VALUES (?, ?, 'auth.session.deleted', 'session', ?)",
            [session.userId, (users as Array<{ email: string }>)[0]?.email ?? null, session.id],
          )
        },
      },
    },
  },
})
