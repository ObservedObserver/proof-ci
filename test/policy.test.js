import { test } from 'node:test'
import assert from 'node:assert/strict'
import { generateKeyPairSync } from 'node:crypto'
import { assertEnvironment, checkName, encodeKey, parsePolicy, publicKey } from '../src/policy.js'

const key = encodeKey(generateKeyPairSync('ed25519').publicKey)
const env = { platform: 'linux', arch: 'x64', node: '24.11.1' }
const spec = { command: 'node --test', maxAgeSeconds: 60, publicKeys: [key], environments: [env] }
const valid = { version: 1, repository: 'example/demo', checks: { unit: spec } }
const parse = value => parsePolicy(Buffer.from(JSON.stringify(value)))
const withSpec = changes => ({ ...valid, checks: { unit: { ...spec, ...changes } } })
const withEnv = changes => withSpec({ environments: [env, { ...env, ...changes }] })
function without(value, name) {
  const { [name]: _, ...rest } = value
  return rest
}

test('a policy accepts the documented limits', () => {
  assert.deepEqual(parse(valid), valid)
  for (const changes of [{ maxAgeSeconds: 1 }, { maxAgeSeconds: 604800 }, { allowTreeReceipts: true },
    { allowTreeReceipts: false }]) assert.deepEqual(parse(withSpec(changes)), withSpec(changes))
  const bytes = Buffer.from(JSON.stringify(valid).padEnd(65536))
  assert.deepEqual(parsePolicy(bytes), valid)
  assert.throws(() => parsePolicy(Buffer.concat([bytes, Buffer.from(' ')])), /Policy exceeds 64 KiB/)
})

const fields = /Expected exactly these fields/
const header = /Expected policy version 1 and an owner\/repository name/
const lifetime = /Lifetime must be 1–604800 seconds/
const command = /Expected a test command/
const environments = /Each environment must specify platform, arch and node/
/** @type {[string, unknown, RegExp][]} */
const rejected = [
  ['a null policy', null, fields],
  ['an array policy', [valid], fields],
  ['a missing policy field', without(valid, 'repository'), fields],
  ['an unknown policy field', { ...valid, extra: true }, fields],
  ['a misnamed policy field', { ...without(valid, 'checks'), check: valid.checks }, fields],
  ['another version', { ...valid, version: 2 }, header],
  ['a text version', { ...valid, version: '1' }, header],
  ['a repository that is not text', { ...valid, repository: ['example/demo'] }, header],
  ['a repository without an owner', { ...valid, repository: 'demo' }, header],
  ['a repository with an extra segment', { ...valid, repository: 'example/demo/other' }, header],
  ['a list of checks', { ...valid, checks: [spec] }, /No checks/],
  ['no checks', { ...valid, checks: {} }, /No checks/],
  ['an invalid check name', { ...valid, checks: { 'unit test': spec } }, /Invalid check name/],
  ['a null check', { ...valid, checks: { unit: null } }, fields],
  ['a missing check field', { ...valid, checks: { unit: without(spec, 'command') } }, fields],
  ['an unknown check field', withSpec({ extra: true }), fields],
  ['a consent flag that is not boolean', withSpec({ allowTreeReceipts: 'true' }), /allowTreeReceipts must be boolean/],
  ['a command that is not text', withSpec({ command: ['node'] }), command],
  ['a blank command', withSpec({ command: ' ' }), command],
  ['a command with a null byte', withSpec({ command: 'node\0' }), command],
  ['a zero lifetime', withSpec({ maxAgeSeconds: 0 }), lifetime],
  ['a lifetime over a week', withSpec({ maxAgeSeconds: 604801 }), lifetime],
  ['a fractional lifetime', withSpec({ maxAgeSeconds: 1.5 }), lifetime],
  ['a text lifetime', withSpec({ maxAgeSeconds: '60' }), lifetime],
  ['keys outside a list', withSpec({ publicKeys: key }), /No trusted keys/],
  ['no keys', withSpec({ publicKeys: [] }), /No trusted keys/],
  ['an invalid key after a valid one', withSpec({ publicKeys: [key, 'invalid'] }), /Invalid public key/],
  ['environments outside a list', withSpec({ environments: { length: 1 } }), /No environments/],
  ['no environments', withSpec({ environments: [] }), /No environments/],
  ['a missing environment field', withSpec({ environments: [without(env, 'arch')] }), fields],
  ['an unknown environment field', withEnv({ os: 'linux' }), fields],
  ['an empty environment value', withEnv({ node: '' }), environments],
  ['an environment value that is not text', withEnv({ node: ['24.11.1'] }), environments]
]
for (const [name, value, message] of rejected) {
  test('a policy rejects ' + name, () => assert.throws(() => parse(value), message))
}

test('a policy rejects malformed JSON', () => {
  assert.throws(() => parsePolicy(Buffer.from('{')), SyntaxError)
})

test('a check name is short and starts with a letter or digit', () => {
  assert.equal(checkName('a'.repeat(64)), 'a'.repeat(64))
  for (const name of [undefined, '', '-unit', '__proto__', 'unit.', 'unit\n', 'a'.repeat(65)]) {
    assert.throws(() => checkName(name), /Invalid check name/)
  }
})

test('a trusted key must be the exact encoding of an Ed25519 public key', () => {
  assert.equal(encodeKey(publicKey(key)), key)
  for (const value of [undefined, key + '=', key.slice(1)]) {
    assert.throws(() => publicKey(value), /Invalid public key/)
  }
  // X25519 keys have the same encoded length.
  const other = encodeKey(generateKeyPairSync('x25519').publicKey)
  assert.equal(other.length, key.length)
  assert.throws(() => publicKey(other), /Expected an Ed25519 public key/)
  // The last character holds two unused bits, so another character can decode to the same key.
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_'
  const alias = key.slice(0, -1) + alphabet[alphabet.indexOf(key.at(-1)) + 1]
  assert.deepEqual(Buffer.from(alias, 'base64url'), Buffer.from(key, 'base64url'))
  assert.throws(() => publicKey(alias), /Expected an Ed25519 public key/)
})

test('a local environment must match one approved entry exactly', () => {
  assertEnvironment({ ...spec, environments: [{ ...env, arch: 'arm64' }, env] }, env)
  for (const name of Object.keys(env)) {
    assert.throws(() => assertEnvironment(spec, { ...env, [name]: 'other' }), /not approved/)
    assert.throws(() => assertEnvironment(spec, without(env, name)), fields)
  }
})
