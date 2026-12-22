import { sign, verify } from 'node:crypto'
import { publicKey, assertEnvironment } from './policy.js'
import { signerId } from './receipt.js'

/**
 * @typedef {import('node:crypto').KeyObject} KeyObject
 * @typedef {import('./policy.js').CheckSpec} CheckSpec
 * @typedef {import('./policy.js').Environment} Environment
 * @typedef {import('./git.js').TreeContext} TreeContext
 */
/**
 * @param {TreeContext} context
 * @param {string} signer
 * @param {Environment} env
 * @param {number} timestamp
 */
function message(context, signer, env, timestamp) {
  const { repository, check, base, tree, policyHash } = context.inputs
  return Buffer.from(JSON.stringify([
    'proof-ci.tree.v2', repository, check, base, tree, policyHash, signer,
    env.platform, env.arch, env.node, timestamp, 'passed'
  ]))
}

/**
 * @param {CheckSpec} spec
 * @param {Environment} env
 * @param {string} signer
 */
export function assertEligible(spec, env, signer) {
  if (!spec.allowTreeReceipts) throw new Error('Base policy does not allow tree receipts')
  if (!spec.publicKeys.includes(signer)) throw new Error('Signing key not enrolled')
  assertEnvironment(spec, env)
}

/**
 * @param {TreeContext} context
 * @param {Environment} env
 * @param {KeyObject} key
 */
export function signTrailer(context, env, key) {
  const { spec, inputs } = context
  const signer = signerId(key)
  assertEligible(spec, env, signer)
  const keyIndex = spec.publicKeys.indexOf(signer)
  const envIndex = spec.environments.findIndex(e =>
    e.platform === env.platform && e.arch === env.arch && e.node === env.node)
  const time = Math.floor(Date.now() / 1000)
  const signature = sign(null, message(context, signer, env, time), key).toString('base64url')
  return ['v2', inputs.check, keyIndex, envIndex, time, signature].join('.')
}

/**
 * @param {string} text
 * @param {TreeContext} context
 */
export function verifyTrailer(text, context, now = Math.floor(Date.now() / 1000)) {
  const { spec, inputs } = context
  const start = 'Proof-CI: v2.' + inputs.check + '.'
  const lines = text.split(/\r?\n/).filter(line => line.startsWith(start))
  if (lines.length !== 1 || lines[0].length > 256) throw new Error('Expected one tree receipt')
  const values = /^(\d+)\.(\d+)\.(\d+)\.([A-Za-z0-9_-]{86})$/.exec(lines[0].slice(start.length))
  if (!values) throw new Error('Malformed tree receipt')
  const [, keyId, envId, seconds, signature] = values
  const time = Number(seconds)
  if (!Number.isSafeInteger(time) || String(time) !== seconds || time > now ||
      now - time >= spec.maxAgeSeconds) throw new Error('Stale or future tree receipt')
  // Index with the original text. Number() would also accept padded forms such as 00.
  const signer = spec.publicKeys[/** @type {any} */ (keyId)]
  const env = spec.environments[/** @type {any} */ (envId)]
  assertEligible(spec, env, signer)
  const bytes = Buffer.from(signature, 'base64url')
  if (bytes.toString('base64url') !== signature ||
      !verify(null, message(context, signer, env, time), publicKey(signer), bytes)) {
    throw new Error('Invalid tree signature')
  }
  return { signer, env, time }
}
