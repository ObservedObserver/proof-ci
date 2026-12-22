#!/usr/bin/env node
import { existsSync, lstatSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { parseArgs } from 'node:util'
import { git, localContext } from '../src/git.js'
import { hook, install, prepare, status, uninstall } from '../src/hooks.js'
import { ensureKey, execute, readKey } from '../src/local.js'
import { assertEnvironment, checkName, environment, parsePolicy } from '../src/policy.js'
import { issue, marker, signerId, updateBody, verifyReceipt } from '../src/receipt.js'

const usage = `proof-ci init [OWNER/REPOSITORY] [--tree] [--workflow]
proof-ci preview init [--prefix preview/] [--builder static|nextjs]
proof-ci preview enable|install|status|uninstall
proof-ci keygen
proof-ci install [CHECK...] [--base origin/main] [--manual]
proof-ci uninstall
proof-ci hook MESSAGE_FILE
proof-ci prepare
proof-ci status
proof-ci run CHECK --base REF
proof-ci verify CHECK --base REF
proof-ci marker CHECK --base REF
proof-ci body CHECK --base REF < original.md > updated.md

Set PROOF_CI_KEY to a private key path. Default: ~/.proof-ci/signing.pem.
Run writes a hidden PR marker to stdout. Test output goes to stderr.`

function originRepository() {
  const url = git('remote', 'get-url', 'origin')
  const match = /^(?:https:\/\/github\.com\/|git@github\.com:|ssh:\/\/git@github\.com\/)([\w-]+\/[\w.-]+?)\/?$/i.exec(url)
  if (!match) throw new Error('Specify OWNER/REPOSITORY for this remote')
  return match[1].replace(/\.git$/, '')
}

/**
 * @param {string} repository
 * @param {boolean | undefined} tree
 * @param {boolean | undefined} workflow
 */
function init(repository, tree, workflow) {
  const filename = '.proof-ci.json'
  if (existsSync(filename)) throw new Error('Policy already exists')
  const destination = '.github/workflows/proof-ci.yml'
  if (workflow) {
    for (const dir of ['.github', '.github/workflows']) {
      const entry = lstatSync(dir, { throwIfNoEntry: false })
      if (entry && !entry.isDirectory()) throw new Error('Expected a regular directory at ' + dir)
    }
    if (lstatSync(destination, { throwIfNoEntry: false })) throw new Error('Workflow already exists')
  }
  const policy = {
    version: 1, repository,
    checks: {
      unit: {
        command: 'node --test', maxAgeSeconds: 86400,
        publicKeys: [ensureKey()], environments: [environment()],
        ...(tree ? { allowTreeReceipts: true } : {})
      }
    }
  }
  const bytes = Buffer.from(JSON.stringify(policy, null, 2) + '\n')
  parsePolicy(bytes)
  if (workflow) {
    const template = readFileSync(new URL('../examples/pull-request.yml', import.meta.url))
    mkdirSync(dirname(destination), { recursive: true })
    writeFileSync(destination, template, { flag: 'wx' })
    console.log('Created ' + destination + '. Review the Node 24, npm ci and node --test steps.')
  }
  writeFileSync(filename, bytes, { flag: 'wx' })
  console.log('Created .proof-ci.json. Review the command, keys and environments before merging it into your base branch.')
}

/**
 * @param {import('../src/git.js').CommitContext} context
 * @param {string} destination
 * @param {string} baseRef
 */
function run(context, destination, baseRef) {
  rmSync(destination, { force: true })
  const { spec, inputs } = context
  const env = environment()
  assertEnvironment(spec, env)
  const signer = signerId(readKey())
  if (!spec.publicKeys.includes(signer)) throw new Error('Signing key not trusted by the base policy')
  execute(inputs.check, spec.command)
  const after = localContext(baseRef, inputs.check)
  if (after.inputs.head !== inputs.head || after.inputs.base !== inputs.base) {
    throw new Error('Git revision changed during the test')
  }
  const token = issue(context, env, readKey())
  verifyReceipt(token, context)
  mkdirSync(dirname(destination), { recursive: true })
  writeFileSync(destination, token + '\n', { flag: 'wx', mode: 0o600 })
  console.log(marker(inputs.check, token))
}

async function main() {
  const { positionals, values } = parseArgs({
    allowPositionals: true, options: {
      builder: { type: 'string' }, prefix: { type: 'string' }, base: { type: 'string' }, help: { type: 'boolean', short: 'h' },
      manual: { type: 'boolean' }, tree: { type: 'boolean' }, workflow: { type: 'boolean' }
    }
  })
  const [command, target] = positionals
  if (values.help || !command) return console.log(usage)
  if (command === 'keygen' && positionals.length === 1) return console.log(ensureKey())
  if (command === 'prepare' || command === 'status') {
    try {
      if (positionals.length !== 1 || Object.keys(values).length) throw new Error(usage)
      process.chdir(git('rev-parse', '--show-toplevel'))
      if (process.env.PROOF_CI_RUNNING) throw new Error('Recursive Proof CI invocation')
      const result = command === 'prepare' ? prepare() : status()
      const ok = result.checks.every(check => !('valid' in check) || check.valid)
      console.log(JSON.stringify({ ok, ...result }))
      if (!ok) process.exitCode = 1
    } catch (/** @type {any} */ error) {
      console.log(JSON.stringify({ ok: false, error: error.message }))
      process.exitCode = 1
    }
    return
  }
  process.chdir(git('rev-parse', '--show-toplevel'))
  if (command === 'preview') {
    try {
      const { previewCommand } = await import('../src/preview-local.js')
      const result = await previewCommand(positionals.slice(1), values, originRepository)
      if (result) console.log(JSON.stringify({ ok: true, ...result }))
    } catch (/** @type {any} */ error) {
      if (target === 'push' || target === 'worker') console.error('Proof CI Preview: deferring to hosted build (' + error.message + ')')
      else {
        console.log(JSON.stringify({ ok: false, error: error.message }))
        process.exitCode = 1
      }
    }
    return
  }
  if (command === 'install') return install(values.base ?? 'origin/main', positionals.slice(1), values.manual ?? false)
  if (command === 'uninstall' && positionals.length === 1) return uninstall()
  if (command === 'init' && positionals.length <= 2) {
    return init(target ?? originRepository(), values.tree, values.workflow)
  }
  if (positionals.length !== 2) throw new Error(usage)
  if (command === 'hook') return hook(target)
  if (!['run', 'verify', 'marker', 'body'].includes(command) || !values.base) throw new Error(usage)
  const file = join(git('rev-parse', '--absolute-git-dir'), 'proof-ci', checkName(target) + '.receipt')
  const context = localContext(values.base, target)
  if (command === 'run') return run(context, file, values.base)
  const token = readFileSync(file, 'utf8').trim()
  verifyReceipt(token, context)
  if (command === 'marker') return console.log(marker(target, token))
  if (command === 'body') return console.log(updateBody(readFileSync(0, 'utf8'), target, token))
  console.log('Verified ' + target + ' for ' + context.inputs.head)
}

try {
  await main()
} catch (/** @type {any} */ error) {
  console.error('proof-ci: ' + error.message)
  process.exitCode = 1
}
