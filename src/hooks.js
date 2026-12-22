import { execFileSync } from 'node:child_process'
import { existsSync, lstatSync, mkdirSync, readFileSync, renameSync, unlinkSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { commit, git, loadContext, treeContext } from './git.js'
import { ensureKey, execute, readKey } from './local.js'
import { environment, sha256 } from './policy.js'
import { signerId } from './receipt.js'
import { assertEligible, signTrailer, verifyTrailer } from './trailer.js'

/**
 * @typedef {import('./policy.js').Environment} Environment
 * @typedef {import('./git.js').TreeContext} TreeContext
 * @typedef {{ ref: string, names: string[], policyHash: string, manual: boolean, hookHash: string | null }} Settings
 */
function paths() {
  const common = resolve(git('rev-parse', '--git-common-dir'))
  return {
    config: join(common, 'proof-ci', 'hook.json'),
    hook: join(common, 'hooks', 'commit-msg')
  }
}

/** @param {string} path */
function shellPath(path) {
  const value = process.platform === 'win32' ? path.replaceAll('\\', '/') : path
  return "'" + value.replaceAll("'", "'\\''") + "'"
}

function script() {
  const cli = fileURLToPath(new URL('../bin/proof-ci.js', import.meta.url))
  // Version managers delete old Node directories. A missing runtime means no
  // receipt, so let the commit through and leave the check to CI.
  return `#!/bin/sh
# Managed by Proof CI
node=${shellPath(process.execPath)}
cli=${shellPath(cli)}
if [ ! -x "$node" ] || [ ! -f "$cli" ]; then
  echo 'Proof CI: deferring to CI. Node or the CLI has moved. Rerun installation' >&2
  exit 0
fi
exec "$node" "$cli" hook "$1"
`
}

/** @returns {Settings} */
export function settings() {
  const { config } = paths()
  if (!existsSync(config)) throw new Error('Run proof-ci install in this repository first')
  return JSON.parse(readFileSync(config, 'utf8'))
}

/**
 * @param {string} base
 * @param {string[]} checks
 * @param {boolean} manual
 */
export function install(base, checks, manual) {
  const { config, hook } = paths()
  const ref = git('rev-parse', '--symbolic-full-name', '--verify', '--end-of-options', base)
  if (!/^refs\/(heads|remotes)\//.test(ref)) throw new Error('Choose a local or remote-tracking base branch')
  const sha = commit(ref)
  const tree = git('rev-parse', sha + '^{tree}')
  const names = [...new Set(checks.length ? checks : ['unit'])]
  const contexts = names.map(name => treeContext(sha, tree, name))
  const signer = ensureKey()
  const env = environment()
  for (const { inputs, spec } of contexts) {
    try {
      assertEligible(spec, env, signer)
    } catch (/** @type {any} */ error) {
      const request = { check: inputs.check, publicKey: signer, environment: env }
      throw new Error(error.message + '. Request review of .proof-ci.json on ' + ref +
        ' and rerun installation after the update.\n' + JSON.stringify(request, null, 2))
    }
  }
  const policyHash = contexts[0].inputs.policyHash
  const previous = existsSync(config) ? settings() : null
  if (previous && previous.manual !== manual) throw new Error('Uninstall before switching hook modes')
  if (!manual) {
    const active = resolve(git('rev-parse', '--git-path', 'hooks/commit-msg'))
    if (active !== hook || lstatSync(dirname(hook), { throwIfNoEntry: false })?.isSymbolicLink()) {
      throw new Error('Custom hooks path. Use install --manual and call proof-ci hook "$1"')
    }
    const existing = lstatSync(hook, { throwIfNoEntry: false })
    if (existing && (!existing.isFile() || sha256(readFileSync(hook)) !== previous?.hookHash)) {
      throw new Error('Existing commit-msg hook left untouched. Use install --manual and call proof-ci hook "$1"')
    }
    mkdirSync(dirname(hook), { recursive: true })
    writeFileSync(hook, script(), { flag: existing ? 'w' : 'wx', mode: 0o755 })
  }
  mkdirSync(dirname(config), { recursive: true })
  const hookHash = manual ? null : sha256(script())
  writeFileSync(config, JSON.stringify({ ref, names, policyHash, manual, hookHash }) + '\n', { mode: 0o600 })
  console.log('Enabled ' + names.join(', ') + ' against ' + ref)
  if (manual) console.log('Add this to your commit-msg hook: proof-ci hook "$1"')
}

export function uninstall() {
  const { config, hook } = paths()
  const { manual, hookHash } = settings()
  if (!manual && existsSync(hook)) {
    if (!lstatSync(hook).isFile() || sha256(readFileSync(hook)) !== hookHash) {
      throw new Error('Refusing to remove a modified hook')
    }
    unlinkSync(hook)
  }
  unlinkSync(config)
  if (manual) console.log('Remove the proof-ci hook invocation from your hook manager')
}

/** @param {string} ref */
function snapshot(ref) {
  const base = commit(ref)
  const head = commit('HEAD')
  if (git('merge-base', base, head) !== base) throw new Error('Base branch has moved')
  const tree = git('write-tree')
  if (git('diff', '--name-only', '--no-ext-diff', '--ignore-submodules=none', tree, '--') ||
      git('ls-files', '--others', '--exclude-standard')) {
    throw new Error('Worktree differs from staged files')
  }
  return { base, head, tree }
}

/** @param {Settings} config */
function plan(config) {
  const { ref, names, policyHash } = config
  const state = snapshot(ref)
  const key = readKey()
  const env = environment()
  const signer = signerId(key)
  const contexts = names.map(name => treeContext(state.base, state.tree, name))
  for (const { inputs, spec } of contexts) {
    if (inputs.policyHash !== policyHash) throw new Error('Policy changed. Review it and reinstall')
    assertEligible(spec, env, signer)
  }
  return { state, key, env, signer, contexts }
}

/**
 * @param {string} path
 * @param {TreeContext} context
 * @param {string} signer
 * @param {Environment} env
 */
function cached(path, context, signer, env) {
  try {
    const line = readFileSync(path, 'utf8').trim()
    const previous = verifyTrailer(line, context)
    if (previous.signer === signer && previous.env.platform === env.platform &&
        previous.env.arch === env.arch && previous.env.node === env.node) return line
  } catch {
    // A missing, expired or mismatched receipt requires a fresh execution.
  }
}

/**
 * @param {Settings} config
 * @param {ReturnType<typeof plan>} pending
 */
function runPlan(config, { state, key, env, signer, contexts }) {
  const cache = join(git('rev-parse', '--absolute-git-dir'), 'proof-ci', 'trees')
  mkdirSync(cache, { recursive: true })
  function unchanged() {
    const current = snapshot(config.ref)
    if (current.head !== state.head || current.base !== state.base || current.tree !== state.tree) {
      throw new Error('Git state changed during the test')
    }
  }
  const results = contexts.map(context => {
    const name = context.inputs.check
    const path = join(cache, name + '.receipt')
    const hit = cached(path, context, signer, env)
    if (hit) return { name, line: hit, reused: true }
    execute(name, context.spec.command)
    unchanged()
    const line = 'Proof-CI: ' + signTrailer(context, env, key)
    const temporary = path + '.' + process.pid
    writeFileSync(temporary, line, { flag: 'wx', mode: 0o600 })
    renameSync(temporary, path)
    return { name, line, reused: false }
  })
  unchanged()
  results.forEach(({ line }, index) => verifyTrailer(line, contexts[index]))
  return results
}

export function prepare() {
  const config = settings()
  const pending = plan(config)
  const checks = runPlan(config, pending).map(({ name, reused }) => ({ name, reused }))
  return { ...pending.state, checks }
}

export function status() {
  const { ref, names } = settings()
  const base = commit(ref)
  const head = commit('HEAD')
  const text = git('show', '-s', '--no-notes', '--no-show-signature', '--format=%B', head)
  const checks = names.map(name => {
    try {
      const context = loadContext(base, head, name)
      const { time } = verifyTrailer(text, context)
      return { name, valid: true, expiresAt: time + context.spec.maxAgeSeconds }
    } catch (/** @type {any} */ error) {
      return { name, valid: false, reason: error.message }
    }
  })
  return { base, head, checks }
}

/** @param {string} filename */
export function hook(filename) {
  if (process.env.PROOF_CI_RUNNING) throw new Error('Recursive commit during a Proof CI test')
  if (existsSync(git('rev-parse', '--git-path', 'MERGE_HEAD'))) return
  const config = settings()
  const original = readFileSync(filename, 'utf8')
  const message = original.replace(/^Proof-CI: v2\.([A-Za-z0-9_-]+)\.[^\r\n]*\r?\n?/gm,
    (line, name) => config.names.includes(name) ? '' : line)
  const summary = message.split(/^.*?------------------------ >8 ------------------------.*$/m, 1)[0]
  if (!execFileSync('git', ['stripspace', '--strip-comments'], { input: summary }).length) return
  let pending
  try {
    pending = plan(config)
  } catch (/** @type {any} */ error) {
    console.error('Proof CI: deferring to CI. ' + error.message)
    if (original !== message) writeFileSync(filename, message)
    return
  }
  const results = runPlan(config, pending)
  const args = results.flatMap(({ line }) => ['--trailer', line])
  const updated = execFileSync('git', ['interpret-trailers', '--no-divider', ...args], { input: message })
  writeFileSync(filename, updated)
}
