import assert from 'node:assert/strict'
import { createRequire } from 'node:module'

const require = createRequire(import.meta.url)
const {
  createSignedServiceAgentCommand,
  verifySignedServiceAgentCommand,
} = require('../electron/service-agent-protocol.cjs')

const secret = 'zy-local-agent-test-secret-with-enough-entropy-123456'
const otherSecret = 'zy-local-agent-different-test-secret-1234567890'
const now = 1796755200000
const command = createSignedServiceAgentCommand('test-super-admin-id', secret, now)

assert.equal(command.action, 'restart-core')
assert.equal(command.issuedAt, now)
assert.equal(verifySignedServiceAgentCommand(command, secret, now)?.id, command.id)
assert.equal(verifySignedServiceAgentCommand(command, otherSecret, now), null)
assert.equal(verifySignedServiceAgentCommand({ ...command, actorUserId: 'tampered-user' }, secret, now), null)
assert.equal(verifySignedServiceAgentCommand(command, secret, now + 90001), null)
assert.equal(verifySignedServiceAgentCommand({ ...command, action: 'run-command' }, secret, now), null)
assert.equal(verifySignedServiceAgentCommand({ ...command, issuedAt: now + 60000 }, secret, now), null)
assert.throws(() => createSignedServiceAgentCommand('', secret, now), TypeError)
assert.throws(() => createSignedServiceAgentCommand('user', 'short', now), TypeError)

console.log('Protocolo de agente verificado: firma HMAC, integridad, caducidad, acción permitida y rechazo de órdenes alteradas.')
