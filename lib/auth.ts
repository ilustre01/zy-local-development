import 'server-only'
import { betterAuth } from 'better-auth'
import { APIError } from 'better-auth/api'
import { username } from 'better-auth/plugins'
import type { ResultSetHeader, RowDataPacket } from 'mysql2/promise'
import { getDatabasePool } from '@/lib/db'

const pool = getDatabasePool()

function databaseErrorCode(error: unknown): string | undefined {
  if (error && typeof error === 'object' && 'code' in error && typeof error.code === 'string') {
    return error.code
  }
  return undefined
}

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
      delete: {
        before: async (user) => {
          const [rows] = await pool.execute<(RowDataPacket & { protected: number })[]>(
            `SELECT 1 AS protected FROM auth_user_roles
             INNER JOIN roles ON roles.id = auth_user_roles.role_id
             WHERE auth_user_roles.user_id = ? AND roles.name = 'SUPER_ADMIN' LIMIT 1`,
            [user.id],
          )
          return rows.length === 0
        },
      },
      create: {
        before: async (user) => {
        let bootstrapRows: (RowDataPacket & { initialized: number | boolean })[]
        let existingOwners: RowDataPacket[]
        try {
          ;[bootstrapRows] = await pool.execute<(RowDataPacket & { initialized: number | boolean })[]>(
            'SELECT initialized FROM auth_bootstrap WHERE singleton_id = 1',
          )
          ;[existingOwners] = await pool.execute<RowDataPacket[]>(
            `SELECT auth_user_roles.user_id FROM auth_user_roles
             INNER JOIN roles ON roles.id = auth_user_roles.role_id
             WHERE roles.name = ? LIMIT 1`,
            ['SUPER_ADMIN'],
          )
        } catch (error) {
          const code = databaseErrorCode(error)
          console.error('[auth] Signup preflight failed.', { code: code ?? 'unknown' })
          if (code === 'ER_NO_SUCH_TABLE' || code === 'ER_BAD_FIELD_ERROR') {
            throw new APIError('SERVICE_UNAVAILABLE', {
              code: 'AUTH_SCHEMA_INCOMPLETE',
              message: 'Faltan tablas de autenticación o de propietario. Ejecuta pnpm db:migrate y revisa /api/health.',
            })
          }
          if (code === 'ER_ACCESS_DENIED_ERROR' || code === 'ER_DBACCESS_DENIED_ERROR') {
            throw new APIError('SERVICE_UNAVAILABLE', {
              code: 'DATABASE_UNAVAILABLE',
              message: 'MariaDB rechazó las credenciales DB_USER/DB_PASSWORD configuradas.',
            })
          }
          throw new APIError('SERVICE_UNAVAILABLE', {
            code: 'DATABASE_UNAVAILABLE',
            message: 'No se pudo conectar a MariaDB/MySQL. Comprueba XAMPP y la configuración DB_* local.',
          })
        }

        if (bootstrapRows.length !== 1) {
          throw new APIError('SERVICE_UNAVAILABLE', {
            code: 'AUTH_SCHEMA_INCOMPLETE',
            message: 'Falta la fila de inicialización del propietario. Ejecuta pnpm db:migrate y revisa /api/health.',
          })
        }

        const initialized = Boolean(bootstrapRows[0].initialized)
        const ownerEmail = process.env.ZY_MASTER_ADMIN_EMAIL?.trim().toLowerCase()
        if (!initialized && existingOwners.length === 0) {
          if (!ownerEmail) {
            throw new APIError('SERVICE_UNAVAILABLE', {
              code: 'OWNER_CONFIG_MISSING',
              message: 'El servidor debe configurar ZY_MASTER_ADMIN_EMAIL antes del registro inicial.',
            })
          }
          if (user.email.trim().toLowerCase() !== ownerEmail) {
            throw new APIError('FORBIDDEN', {
              code: 'OWNER_EMAIL_REQUIRED',
              message: 'El registro inicial está reservado al correo propietario configurado en el servidor.',
            })
          }
        }

        return { data: user }
      },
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
          const [existingOwners] = await connection.execute<(RowDataPacket & { user_id: string })[]>(
            `SELECT auth_user_roles.user_id FROM auth_user_roles
             INNER JOIN roles ON roles.id = auth_user_roles.role_id
             WHERE roles.name = ? LIMIT 1`,
            ['SUPER_ADMIN'],
          )

          const configuredOwnerEmail = process.env.ZY_MASTER_ADMIN_EMAIL?.trim().toLowerCase()
          const isFirstUser = !Boolean(bootstrapRows[0].initialized)
            && existingOwners.length === 0
            && Boolean(configuredOwnerEmail)
            && user.email.trim().toLowerCase() === configuredOwnerEmail
          const roleName = isFirstUser ? 'SUPER_ADMIN' : 'USER'
          if (existingOwners.length > 0 && !Boolean(bootstrapRows[0].initialized)) {
            await connection.execute('UPDATE auth_bootstrap SET initialized = TRUE WHERE singleton_id = 1')
          }
            const [assignment] = await connection.execute<ResultSetHeader>(
              'INSERT INTO auth_user_roles (user_id, role_id) SELECT ?, id FROM roles WHERE name = ?',
              [user.id, roleName],
            )
            if (assignment.affectedRows !== 1) {
              throw new Error('The default authentication role could not be assigned.')
            }

            await connection.execute(
              'INSERT INTO admin_user_controls (user_id, status) VALUES (?, ?)',
              [user.id, 'active'],
            )
            await connection.execute(
              `INSERT INTO admin_audit_logs (actor_user_id, actor_email, action, entity_type, entity_id, details)
               VALUES (?, ?, ?, ?, ?, JSON_OBJECT(?, ?))`,
              [user.id, user.email, 'account.created', 'user', user.id, 'initialRole', roleName],
            )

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
    session: {
      create: {
        before: async (session) => {
          const [rows] = await pool.execute<(RowDataPacket & { status: string })[]>(
            'SELECT status FROM admin_user_controls WHERE user_id = ? LIMIT 1',
            [session.userId],
          )
          if (rows[0]?.status === 'suspended') return false
        },
        after: async (session) => {
          const [users] = await pool.execute<(RowDataPacket & { email: string })[]>(
            'SELECT email FROM `user` WHERE id = ? LIMIT 1',
            [session.userId],
          )
          await pool.execute(
            `INSERT INTO admin_audit_logs (actor_user_id, actor_email, action, entity_type, entity_id)
             VALUES (?, ?, 'auth.session.created', 'session', ?)`,
            [session.userId, users[0]?.email ?? null, session.id],
          )
        },
      },
      delete: {
        after: async (session) => {
          const [users] = await pool.execute<(RowDataPacket & { email: string })[]>(
            'SELECT email FROM `user` WHERE id = ? LIMIT 1',
            [session.userId],
          )
          await pool.execute(
            `INSERT INTO admin_audit_logs (actor_user_id, actor_email, action, entity_type, entity_id)
             VALUES (?, ?, 'auth.session.deleted', 'session', ?)`,
            [session.userId, users[0]?.email ?? null, session.id],
          )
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
