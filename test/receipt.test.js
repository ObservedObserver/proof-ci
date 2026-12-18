import { test } from 'node:test'
import assert from 'node:assert/strict'
import { generateKeyPairSync } from 'node:crypto'
import { extract, issue, updateBody, verifyReceipt, signerId } from '../src/receipt.js'

test('replacing a marker preserves the description and other checks', () => {
  const before = 'Summary\r\n<!-- proof-ci:unit old -->\r\n<!-- proof-ci:lint other -->'
  const updated = updateBody(before, 'unit', 'current')
  assert.equal(updated, 'Summary\n<!-- proof-ci:lint other -->\n\n<!-- proof-ci:unit current -->')
  assert.equal(extract(updated, 'unit'), 'current')
  assert.equal(updateBody(updated, 'unit', 'current'), updated)
})

test('a receipt is valid only for the approved inputs, key, environment and time window', () => {
  const { privateKey } = generateKeyPairSync('ed25519')
  const env = { platform: 'darwin', arch: 'arm64', node: '22.20.0' }
  const inputs = {
    repository: 'example/demo', check: 'unit', base: '1'.repeat(40), head: '2'.repeat(40),
    tree: '3'.repeat(40), policyHash: '4'.repeat(64)
  }
  const spec = { publicKeys: [signerId(privateKey)], environments: [env], maxAgeSeconds: 60 }
  const context = { inputs, spec }
  const token = issue(context, env, privateKey)
  const { passedAt } = verifyReceipt(token, context)
  assert.equal(verifyReceipt(token, context, passedAt + 59).result, 'passed')
  assert.throws(() => verifyReceipt(token, context, passedAt + 60))
  assert.throws(() => verifyReceipt(token, context, passedAt - 1))
  for (const key of Object.keys(inputs)) {
    assert.throws(() => verifyReceipt(token, { spec, inputs: { ...inputs, [key]: 'changed' } }))
  }
  assert.throws(() => verifyReceipt(token, { inputs, spec: { ...spec, publicKeys: [] } }))
  const linux = { ...env, platform: 'linux' }
  assert.throws(() => verifyReceipt(token, { inputs, spec: { ...spec, environments: [linux] } }))
  assert.throws(() => issue(context, linux, privateKey))

  const parts = token.split('.')
  const modified = { ...JSON.parse(Buffer.from(parts[2], 'base64url')), passedAt: passedAt + 1 }
  parts[2] = Buffer.from(JSON.stringify(modified)).toString('base64url')
  assert.throws(() => verifyReceipt(parts.join('.'), context, passedAt + 1), /signature/)
})
