'use strict'

const { createHmac, randomUUID, timingSafeEqual } = require('node:crypto')

const MAX_LIFETIME_MS = 90000
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

function createSignedServiceAgentCommand(actorUserId, secret, now = Date.now()) {
  if (typeof secret !== 'string' || secret.length < 32) {
    throw new TypeError('El secreto del agente local no es válido.')
  }
  if (typeof actorUserId !== 'string' || actorUserId.length < 1 || actorUserId.length > 160) {
    throw new TypeError('El identificador del administrador no es válido.')
  }
  if (!Number.isSafeInteger(now)) throw new TypeError('La fecha de la orden no es válida.')

  const payload = {
    version: 1,
    id: randomUUID(),
    action: 'restart-core',
    actorUserId,
    issuedAt: now,
    expiresAt: now + MAX_LIFETIME_MS,
  }
  const signature = createHmac('sha256', secret).update(JSON.stringify(payload), 'utf8').digest('hex')
  return { ...payload, signature }
}

function verifySignedServiceAgentCommand(value, secret, now = Date.now()) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null
  if (typeof secret !== 'string' || secret.length < 32 || !Number.isSafeInteger(now)) return null

  const input = value
  if (
    input.version !== 1 ||
    typeof input.id !== 'string' ||
    !UUID_PATTERN.test(input.id) ||
    input.action !== 'restart-core' ||
    typeof input.actorUserId !== 'string' ||
    input.actorUserId.length < 1 ||
    input.actorUserId.length > 160 ||
    !Number.isSafeInteger(input.issuedAt) ||
    !Number.isSafeInteger(input.expiresAt) ||
    typeof input.signature !== 'string' ||
    !/^[a-f0-9]{64}$/.test(input.signature)
  ) return null

  if (
    input.issuedAt > now + 30000 ||
    input.expiresAt <= now ||
    input.expiresAt <= input.issuedAt ||
    input.expiresAt - input.issuedAt > MAX_LIFETIME_MS
  ) return null

  const payload = {
    version: input.version,
    id: input.id,
    action: input.action,
    actorUserId: input.actorUserId,
    issuedAt: input.issuedAt,
    expiresAt: input.expiresAt,
  }
  const expected = createHmac('sha256', secret).update(JSON.stringify(payload), 'utf8').digest()
  const received = Buffer.from(input.signature, 'hex')
  if (received.length !== expected.length || !timingSafeEqual(received, expected)) return null

  return { ...payload, signature: input.signature }
}

module.exports = {
  createSignedServiceAgentCommand,
  verifySignedServiceAgentCommand,
}
