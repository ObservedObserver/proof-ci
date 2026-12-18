import { test } from 'node:test'
import assert from 'node:assert/strict'
import { generateKeyPairSync } from 'node:crypto'
import { signerId } from '../src/receipt.js'
import { signTrailer, verifyTrailer } from '../src/trailer.js'

test('a tree signature survives a message edit but requires explicit consent and unchanged signed inputs', () => {
  const { privateKey } = generateKeyPairSync('ed25519')
  const signer = signerId(privateKey)
  const env = { platform: 'linux', arch: 'x64', node: '22.20.0' }
  const spec = { publicKeys: [signer], environments: [env], allowTreeReceipts: true, maxAgeSeconds: 120 }
  const inputs = { repository: 'example/widget', base: 'base', tree: 'tree', check: 'unit', policyHash: 'hash' }
  const context = { spec, inputs }
  const line = 'Proof-CI: ' + signTrailer(context, env, privateKey)
  const { time } = verifyTrailer('New message\n\n' + line, context)
  for (const field of Object.keys(inputs)) {
    assert.throws(() => verifyTrailer(line, { spec, inputs: { ...inputs, [field]: 'other' } }))
  }
  assert.throws(() => verifyTrailer(line, context, time + 120))
  assert.throws(() => verifyTrailer(line, context, time - 1))
  assert.throws(() => verifyTrailer(line + '\n' + line, context))
  assert.throws(() => verifyTrailer(line, { spec: { ...spec, allowTreeReceipts: false }, inputs }))
  assert.throws(() => verifyTrailer(line, { spec: { ...spec, environments: [{ ...env, arch: 'arm64' }] }, inputs }))
})
