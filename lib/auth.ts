import 'server-only'
import { betterAuth } from 'better-auth'
import { username } from 'better-auth/plugins'
import type { ResultSetHeader, RowDataPacket } from 'mysql2/promise'
import { getDatabasePool } from '@/lib/db'

const pool = getDatabasePool()

export const auth = betterAuth({
  appName: 'ZY LOCAL',
  database: pool,
  baseURL:
    process.env.BETTER_AUTH_URL ??
    (process.env.VERCEL_PROJECT_PRODUCTION_URL
      ? `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}`
      : process.env.VERCEL_URL
        ? `https://${process.env.VERCEL_URL}`
        : process.env.V0_RUNTIME_URL ?? 'http://localhost:3000'),
  emailAndPassword: {
    enabled: true,
    autoSignIn: true,
    minPasswordLength: 12,
    requireEmailVerification: false,
  },
  plugins: [username({ displayUsername: false })],
  trustedOrigins: [
    ...(process.env.NODE_ENV === 'development'
      ? [
          'http://localhost:3000',
          ...(process.env.V0_RUNTIME_URL ? [process.env.V0_RUNTIME_URL] : []),
          ...(process.env.V0_DEV_APP_URL ? [process.env.V0_DEV_APP_URL] : []),
          ...(process.env.V0_BUILD_URL ? [process.env.V0_BUILD_URL] : []),
          ...(process.env.V0_SANDBOX_URL ? [process.env.V0_SANDBOX_URL] : []),
        ]
      : []),
    ...(process.env.NODE_ENV === 'production'
      ? [
          ...(process.env.VERCEL_URL ? [`https://${process.env.VERCEL_URL}`] : []),
          ...(process.env.VERCEL_PROJECT_PRODUCTION_URL
            ? [`https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}`]
            : []),
        ]
      : []),
  ],
  session: {
    expiresIn: 60 * 60 * 24 * 7,
    updateAge: 60 * 60 * 24,
  },
  databaseHooks: {
    user: {
      create: {
        after: async (user) => {
          const connection = await pool.getConnection()
          try {
            await connection.beginTransaction()
            const [bootstrapRows] = await connection.execute<(RowDataPacket & { initialized: number | boolean })[]>(
              'SELECT initialized FROM auth_bootstrap WHERE singleton_id = 1 FOR UPDATE',
            )
            if (bootstrapRows.length !== 1) {
              throw new Error('The authentication bootstrap row is missing.')
            }

            const isFirstUser = !Boolean(bootstrapRows[0].initialized)
            const [assignment] = await connection.execute<ResultSetHeader>(
              'INSERT INTO auth_user_roles (user_id, role_id) SELECT ?, id FROM roles WHERE name = ?',
              [user.id, isFirstUser ? 'primary_admin' : 'user'],
            )
            if (assignment.affectedRows !== 1) {
              throw new Error('The default authentication role could not be assigned.')
            }

            if (isFirstUser) {
              await connection.execute(
                'UPDATE auth_bootstrap SET initialized = TRUE WHERE singleton_id = 1',
              )
            }
            await connection.commit()
          } catch (error) {
            await connection.rollback().catch(() => undefined)
            const code = error && typeof error === 'object' && 'code' in error ? String(error.code) : 'unknown'
            console.error('[auth] Could not assign the new account role.', { code })
            throw new Error('Account setup could not be completed.')
          } finally {
            connection.release()
          }
        },
      },
    },
  },
  ...(process.env.NODE_ENV === 'development'
    ? {
        advanced: {
          defaultCookieAttributes: {
            sameSite: 'none' as const,
            secure: true,
          },
        },
      }
    : {}),
})
