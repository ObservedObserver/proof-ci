import { execFileSync, spawnSync } from 'node:child_process'
import { mkdirSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { commit, git } from '../src/git.js'

const ref = 'refs/remotes/origin/main'

function setup() {
  const args = process.argv.slice(2)
  if (args.some(arg => arg !== '--manual')) throw new Error('Usage: npm run setup [-- --manual]')
  const base = commit(ref)
  const common = resolve(git('rev-parse', '--git-common-dir'))
  const runtime = join(common, 'proof-ci', 'runtime', base)
  // The installed hook must not import the files under development.
  const files = git('ls-tree', '-r', '--name-only', base, '--', 'package.json', 'bin', 'src')
  for (const file of files.split('\n')) {
    if (!/^(?:package\.json|bin\/proof-ci\.js|src\/[a-z0-9-]+\.js)$/.test(file)) continue
    const path = join(runtime, file)
    const bytes = execFileSync('git', ['--no-replace-objects', 'cat-file', 'blob', base + ':' + file])
    mkdirSync(dirname(path), { recursive: true })
    writeFileSync(path, bytes)
  }
  const cli = join(runtime, 'bin', 'proof-ci.js')
  const child = spawnSync(process.execPath, [cli, 'install', '--base', ref, ...args], {
    stdio: 'inherit', windowsHide: true
  })
  if (child.error) throw child.error
  process.exitCode = child.status ?? 1
}

try {
  setup()
} catch (/** @type {any} */ error) {
  console.error('Proof CI setup failed. Check that origin/main is available. ' + error.message)
  process.exitCode = 1
}
