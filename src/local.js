import { createPrivateKey, generateKeyPairSync } from 'node:crypto'
import { spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { delimiter, dirname, join, resolve } from 'node:path'
import { git } from './git.js'
import { signerId } from './receipt.js'

const keyFile = resolve(process.env.PROOF_CI_KEY || join(homedir(), '.proof-ci', 'signing.pem'))

export function readKey() {
  return createPrivateKey(readFileSync(keyFile))
}

export function ensureKey() {
  if (!existsSync(keyFile)) {
    mkdirSync(dirname(keyFile), { recursive: true, mode: 0o700 })
    const { privateKey } = generateKeyPairSync('ed25519')
    writeFileSync(keyFile, privateKey.export({ format: 'pem', type: 'pkcs8' }), { flag: 'wx', mode: 0o600 })
    console.error('Created private key at ' + keyFile)
  }
  return signerId(readKey())
}

/**
 * @param {string} check
 * @param {string} command
 */
export function execute(check, command) {
  console.error('Running ' + check + ': ' + command)
  const childEnv = { ...process.env }
  const pathKey = Object.keys(childEnv).find(key => key.toUpperCase() === 'PATH') ?? 'PATH'
  childEnv[pathKey] = [dirname(process.execPath), childEnv[pathKey]].filter(Boolean).join(delimiter)
  // Git exports the caller's private repository and index in linked worktree hooks.
  // Let tests discover their own checkout, including any nested Git fixtures.
  for (const name of git('rev-parse', '--local-env-vars').split(/\r?\n/)) delete childEnv[name]
  delete childEnv.PROOF_CI_KEY
  delete childEnv.NODE_TEST_CONTEXT
  childEnv.PROOF_CI_RUNNING = '1'
  const child = spawnSync(command, {
    shell: true, stdio: ['ignore', 2, 2], env: childEnv, windowsHide: true
  })
  if (child.error) throw child.error
  if (child.status !== 0) throw new Error('Test command failed (' + (child.signal ?? child.status) + ')')
}
