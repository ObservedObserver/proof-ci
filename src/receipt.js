import { sign, verify, createPublicKey } from 'node:crypto'
import { assertEnvironment, checkName, encodeKey, publicKey } from './policy.js'

/**
 * @typedef {import('node:crypto').KeyObject} KeyObject
 * @typedef {import('./policy.js').Environment} Environment
 * @typedef {import('./git.js').CommitContext} CommitContext
 * @typedef {CommitContext['inputs'] & { signer: string, environment: Environment, passedAt: number,
 *   result: 'passed' }} Receipt
 */
const prefix = 'proof-ci.v1.'
const seconds = () => Math.floor(Date.now() / 1000)

/** @param {KeyObject} privateKey */
export function signerId(privateKey) {
  if (privateKey.asymmetricKeyType !== 'ed25519') throw new Error('Expected an Ed25519 signing key')
  return encodeKey(createPublicKey(privateKey))
}

/**
 * @param {CommitContext} context
 * @param {Environment} environment
 * @param {KeyObject} privateKey
 */
export function issue(context, environment, privateKey) {
  const signer = signerId(privateKey)
  if (!context.spec.publicKeys.includes(signer)) throw new Error('Untrusted signing key')
  assertEnvironment(context.spec, environment)
  const body = { ...context.inputs, signer, environment, passedAt: seconds(), result: 'passed' }
  const message = prefix + Buffer.from(JSON.stringify(body)).toString('base64url')
  const signature = sign(null, Buffer.from(message), privateKey)
  return message + '.' + signature.toString('base64url')
}

/**
 * @param {string} token
 * @param {CommitContext} context
 * @returns {Receipt}
 */
export function verifyReceipt(token, context, now = seconds()) {
  if (typeof token !== 'string' || token.length > 4096) throw new Error('Invalid receipt length')
  const match = /^(proof-ci\.v1\.([A-Za-z0-9_-]+))\.([A-Za-z0-9_-]{86})$/.exec(token)
  if (!match) throw new Error('Malformed receipt')
  const [, message, payload, signature] = match
  const body = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'))
  if (!context.spec.publicKeys.includes(body?.signer)) throw new Error('Untrusted signer')
  const bytes = Buffer.from(signature, 'base64url')
  if (bytes.toString('base64url') !== signature ||
      !verify(null, Buffer.from(message), publicKey(body.signer), bytes)) {
    throw new Error('Invalid signature')
  }
  for (const [field, expected] of Object.entries(context.inputs)) {
    if (body[field] !== expected) throw new Error('Receipt mismatch: ' + field)
  }
  if (body.result !== 'passed') throw new Error('Check did not pass')
  if (!Number.isSafeInteger(body.passedAt) || body.passedAt > now ||
      now - body.passedAt >= context.spec.maxAgeSeconds) throw new Error('Stale or future receipt')
  assertEnvironment(context.spec, body.environment)
  return body
}

/**
 * @param {string} name
 * @param {string} token
 */
export function marker(name, token) {
  return '<!-- proof-ci:' + checkName(name) + ' ' + token + ' -->'
}

/**
 * @param {string} body
 * @param {string} name
 * @param {string} token
 */
export function updateBody(body, name, token) {
  const start = '<!-- proof-ci:' + checkName(name) + ' '
  const lines = body.split(/\r?\n/).filter(line => {
    const text = line.trim()
    return !(text.startsWith(start) && text.endsWith(' -->') && !text.slice(start.length, -4).includes(' '))
  })
  while (lines.at(-1) === '') lines.pop()
  return [...lines, ...(lines.length ? [''] : []), marker(name, token)].join('\n')
}

/**
 * @param {string | null | undefined} body
 * @param {string} name
 */
export function extract(body, name) {
  const start = '<!-- proof-ci:' + checkName(name) + ' '
  const lines = (body ?? '').split(/\r?\n/).map(line => line.trim()).filter(line => line.startsWith(start))
  if (lines.length !== 1 || !lines[0].endsWith(' -->')) throw new Error('Expected one receipt for this check')
  return lines[0].slice(start.length, -4)
}
