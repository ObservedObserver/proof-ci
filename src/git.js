import { execFileSync } from 'node:child_process'
import { checkName, parsePolicy, sha256 } from './policy.js'

/**
 * @typedef {import('./policy.js').CheckSpec} CheckSpec
 * @typedef {{ repository: string, check: string, base: string, tree: string, policyHash: string }} TreeInputs
 * @typedef {{ spec: CheckSpec, inputs: TreeInputs }} TreeContext
 * @typedef {{ spec: CheckSpec, inputs: TreeInputs & { head: string } }} CommitContext
 */
/** @param {string[]} args */
export function git(...args) {
  return execFileSync('git', ['--no-replace-objects', ...args], {
    encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], timeout: 15000
  }).trimEnd()
}

/** @param {string} ref */
export function commit(ref) {
  return git('rev-parse', '--verify', '--end-of-options', ref + '^{commit}')
}

export function assertClean() {
  if (git('status', '--porcelain=v1', '--untracked-files=normal', '--ignore-submodules=none')) {
    throw new Error('Commit or remove uncommitted changes and untracked files first')
  }
}

/**
 * @param {string} base
 * @param {string} tree
 * @param {string} check
 * @returns {TreeContext}
 */
export function treeContext(base, tree, check) {
  checkName(check)
  const raw = execFileSync('git', ['--no-replace-objects', 'cat-file', 'blob', base + ':.proof-ci.json'],
    { maxBuffer: 65536, stdio: ['ignore', 'pipe', 'pipe'], timeout: 15000 })
  const policy = parsePolicy(raw)
  if (!Object.hasOwn(policy.checks, check)) throw new Error('Unknown check')
  if (git('diff', '--name-only', '--no-renames', '--no-ext-diff', base, tree, '--',
    '.proof-ci.json', '.github/workflows', '.github/actions')) {
    throw new Error('Policy or workflow changed')
  }
  return {
    spec: policy.checks[check],
    inputs: { repository: policy.repository, check, base, tree, policyHash: sha256(raw) }
  }
}

/**
 * @param {string} base
 * @param {string} head
 * @param {string} check
 * @returns {CommitContext}
 */
export function loadContext(base, head, check) {
  const context = treeContext(base, git('rev-parse', head + '^{tree}'), check)
  return { ...context, inputs: { ...context.inputs, head } }
}

/**
 * @param {string} baseRef
 * @param {string} check
 */
export function localContext(baseRef, check) {
  const base = commit(baseRef)
  const head = commit('HEAD')
  if (git('merge-base', base, head) !== base) throw new Error('Update your branch with the base first')
  assertClean()
  return loadContext(base, head, check)
}
