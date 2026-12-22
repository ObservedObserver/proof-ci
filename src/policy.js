import { createHash, createPublicKey } from 'node:crypto'

/**
 * @typedef {{ platform: string, arch: string, node: string }} Environment
 * @typedef {{ command: string, maxAgeSeconds: number, publicKeys: string[], environments: Environment[],
 *   allowTreeReceipts?: boolean }} CheckSpec
 * @typedef {{ version: 1, repository: string, checks: Record<string, CheckSpec> }} Policy
 */
/** @type {(value: unknown) => value is Record<string, unknown>} */
const object = value => value !== null && typeof value === 'object' && !Array.isArray(value)
/** @param {import('node:crypto').BinaryLike} bytes */
export const sha256 = bytes => createHash('sha256').update(bytes).digest('hex')

/**
 * @param {unknown} value
 * @param {string} expected
 */
function fields(value, expected) {
  const names = expected.split(' ')
  if (!object(value) || Object.keys(value).length !== names.length ||
      !names.every(key => Object.hasOwn(value, key))) {
    throw new Error('Expected exactly these fields: ' + expected)
  }
}

/**
 * @param {unknown} name
 * @returns {string}
 */
export function checkName(name) {
  if (typeof name !== 'string' || !/^[a-zA-Z0-9][a-zA-Z0-9_-]{0,63}$/.test(name)) {
    throw new Error('Invalid check name')
  }
  return name
}

/** @param {unknown} encoded */
export function publicKey(encoded) {
  if (typeof encoded !== 'string' || !/^[A-Za-z0-9_-]{59}$/.test(encoded)) {
    throw new Error('Invalid public key')
  }
  const key = createPublicKey({ key: Buffer.from(encoded, 'base64url'), format: 'der', type: 'spki' })
  if (key.asymmetricKeyType !== 'ed25519' || encodeKey(key) !== encoded) {
    throw new Error('Expected an Ed25519 public key')
  }
  return key
}

/** @param {import('node:crypto').KeyObject} key */
export function encodeKey(key) {
  return key.export({ format: 'der', type: 'spki' }).toString('base64url')
}

/**
 * @param {Buffer} bytes
 * @returns {Policy}
 */
export function parsePolicy(bytes) {
  if (bytes.length > 65536) throw new Error('Policy exceeds 64 KiB')
  const policy = JSON.parse(bytes.toString('utf8'))
  fields(policy, 'version repository checks')
  if (policy.version !== 1 || typeof policy.repository !== 'string' ||
      !/^[A-Za-z0-9-]+\/[A-Za-z0-9_.-]+$/.test(policy.repository)) {
    throw new Error('Expected policy version 1 and an owner/repository name')
  }
  if (!object(policy.checks) || !Object.keys(policy.checks).length) throw new Error('No checks')
  for (const [name, spec] of Object.entries(policy.checks)) {
    checkName(name)
    const optional = Object.hasOwn(spec ?? {}, 'allowTreeReceipts')
    fields(spec, 'command maxAgeSeconds publicKeys environments' + (optional ? ' allowTreeReceipts' : ''))
    if (optional && typeof spec.allowTreeReceipts !== 'boolean') {
      throw new Error('allowTreeReceipts must be boolean')
    }
    if (typeof spec.command !== 'string' || !spec.command.trim() || spec.command.includes('\0')) {
      throw new Error('Expected a test command')
    }
    if (!Number.isSafeInteger(spec.maxAgeSeconds) || spec.maxAgeSeconds < 1 ||
        spec.maxAgeSeconds > 604800) throw new Error('Lifetime must be 1–604800 seconds')
    if (!Array.isArray(spec.publicKeys) || !spec.publicKeys.length) throw new Error('No trusted keys')
    spec.publicKeys.forEach(publicKey)
    if (!Array.isArray(spec.environments) || !spec.environments.length) throw new Error('No environments')
    for (const env of spec.environments) {
      fields(env, 'platform arch node')
      if (![env.platform, env.arch, env.node].every(v => typeof v === 'string' && v.length > 0)) {
        throw new Error('Each environment must specify platform, arch and node')
      }
    }
  }
  return policy
}

/** @returns {Environment} */
export function environment() {
  return { platform: process.platform, arch: process.arch, node: process.versions.node }
}

/**
 * @param {CheckSpec} spec
 * @param {Environment} actual
 */
export function assertEnvironment(spec, actual) {
  fields(actual, 'platform arch node')
  if (!spec.environments.some(env => env.platform === actual.platform &&
      env.arch === actual.arch && env.node === actual.node)) {
    throw new Error('Local environment is not approved for this check')
  }
}
