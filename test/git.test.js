import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { fileURLToPath, pathToFileURL } from 'node:url'

const cli = fileURLToPath(new URL('../bin/proof-ci.js', import.meta.url))
const action = fileURLToPath(new URL('../src/action.js', import.meta.url))

function fixture(t, tree = false) {
  const root = mkdtempSync(join(tmpdir(), 'proof-ci-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  const cwd = join(root, 'project')
  mkdirSync(cwd)
  const env = { ...process.env, PROOF_CI_KEY: join(root, 'private.pem'),
    GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: join(root, 'no-config') }
  // Each fixture runs its own hook in a separate repository.
  for (const name of ['GIT_DIR', 'GIT_WORK_TREE', 'GIT_INDEX_FILE', 'GIT_COMMON_DIR', 'PROOF_CI_RUNNING']) {
    delete env[name]
  }
  function exec(bin, args, extra = {}, dir = cwd, expected = 0) {
    const run = spawnSync(bin, args, { cwd: dir, env: { ...env, ...extra }, encoding: 'utf8' })
    assert.equal(run.status, expected, run.stderr || run.error?.message)
    return run.stdout.trim()
  }
  const git = (...args) => exec('git', args)
  const proof = (...args) => exec(process.execPath, [cli, ...args])
  const write = (name, data) => writeFileSync(join(cwd, name), data)
  git('init', '-b', 'main')
  git('config', 'user.name', 'Fixture')
  git('config', 'user.email', 'fixture@example.invalid')
  proof('init', 'example/demo', ...(tree ? ['--tree'] : []))
  write('check.test.js', 'if (process.env.FAIL_CHECK) throw Error("failure")')
  git('add', '.')
  git('commit', '-m', 'chore: set policy')
  const base = git('rev-parse', 'HEAD')
  git('switch', '-c', 'feature')
  write('feature.txt', 'change')
  git('add', '.')
  git('commit', '-m', 'feat: update fixture')
  return { root, cwd, git, proof, write, exec, base, head: git('rev-parse', 'HEAD') }
}

for (const mode of ['body', 'trailer']) {
  test('only the tested same-repo merge can reuse a receipt from the ' + mode, t => {
    const { root, cwd, git, proof, exec, base } = fixture(t, mode === 'trailer')
    const args = ['unit', '--base', 'main']
    let body = null
    if (mode === 'body') {
      body = proof('run', ...args)
      assert.match(body, /^<!-- proof-ci:unit proof-ci\.v1\./)
      assert.equal(proof('marker', ...args), body)
      assert.equal(proof('verify', ...args), 'Verified unit for ' + git('rev-parse', 'HEAD'))
    } else {
      proof('install', '--base', 'main')
      git('commit', '--amend', '--no-edit')
      git('commit', '--amend', '--no-edit')
      proof('uninstall')
    }
    const head = git('rev-parse', 'HEAD')
    git('switch', 'main')
    git('merge', '--no-ff', 'feature', '-m', 'chore: simulate GitHub merge')
    const merge = git('rev-parse', 'HEAD')
    const checkout = join(root, 'runner')
    git('clone', '--depth=2', pathToFileURL(cwd).href, checkout)
    const repo = { full_name: 'example/demo' }
    const pr = { body, base: { sha: base, repo }, head: { sha: head, repo } }
    let log
    function decision(changes = {}, vars = {}) {
      const event = join(root, 'event.json')
      const output = join(root, 'output')
      writeFileSync(event, JSON.stringify({ pull_request: { ...pr, ...changes } }))
      writeFileSync(output, '')
      log = exec(process.execPath, [action], {
        GITHUB_EVENT_NAME: 'pull_request', GITHUB_REPOSITORY: 'example/demo', GITHUB_SHA: merge,
        GITHUB_EVENT_PATH: event, GITHUB_OUTPUT: output, INPUT_CHECK: 'unit', INPUT_DIRECTORY: 'runner', ...vars
      }, root)
      return readFileSync(output, 'utf8').trim()
    }
    assert.equal(decision(), 'skip=true')
    if (body) {
      assert.equal(decision({ body: null }), 'skip=false')
      assert.equal(log, 'Proof CI: run CI (commit receipt: Expected one receipt for this check)')
      assert.equal(decision({ body: body + '\n' + body }), 'skip=false')
      // JSON errors quote the unsigned payload, which must not reach the log as a workflow command.
      // Node quotes only the first few characters, so each form needs its own payload.
      for (const [text, quoted] of [['x\n::error::y', /x ::error/], ['##[error]z', / error z/]]) {
        const token = 'proof-ci.v1.' + Buffer.from(text).toString('base64url') + '.' + 'A'.repeat(86)
        assert.equal(decision({ body: '<!-- proof-ci:unit ' + token + ' -->' }), 'skip=false')
        assert.match(log, /^Proof CI: run CI \(commit receipt: .*JSON/)
        assert.match(log, quoted)
        assert.doesNotMatch(log, /[\r\n#[\]]/)
      }
    } else {
      assert.equal(decision({}, { GITHUB_REPOSITORY: 'example/other' }), 'skip=false')
      assert.match(log, /external or missing repository/)
      git('switch', 'feature')
      git('commit', '--amend', '-m', 'feat: drop the trailer')
      const bare = git('rev-parse', 'HEAD')
      git('switch', '-c', 'unsigned', 'main~1')
      git('merge', '--no-ff', 'feature', '-m', 'chore: simulate GitHub merge')
      const unsigned = join(root, 'unsigned')
      git('clone', '--depth=2', pathToFileURL(cwd).href, unsigned)
      assert.equal(decision({ head: { sha: bare, repo } },
        { INPUT_DIRECTORY: 'unsigned', GITHUB_SHA: git('rev-parse', 'HEAD') }), 'skip=false')
      assert.equal(log, 'Proof CI: run CI (commit receipt: Expected one receipt for this check; ' +
        'tree receipt: Expected one tree receipt)')
    }
    assert.equal(decision({ head: { sha: head, repo: { full_name: 'fork/demo' } } }), 'skip=false')
    assert.equal(decision({ base: { sha: head, repo } }), 'skip=false')
    assert.equal(decision({}, { GITHUB_EVENT_NAME: 'pull_request_target' }), 'skip=false')
    assert.equal(decision({}, { INPUT_CHECK: 'other' }), 'skip=false')
    assert.equal(log, 'Proof CI: run CI (Unknown check)')
  })
}

test('the hook never attests a partial commit and blocks a failing staged test', t => {
  const { proof, git, write, exec, cwd } = fixture(t, true)
  proof('install', '--base', 'main')
  write('feature.txt', 'staged')
  git('add', 'feature.txt')
  write('feature.txt', 'different')
  git('commit', '-m', 'feat: partial')
  assert.doesNotMatch(git('show', '-s', '--format=%B'), /Proof-CI:/)
  const current = git('rev-parse', 'HEAD')
  exec('git', ['commit', '-am', 'test: must fail'], { FAIL_CHECK: '1' }, cwd, 1)
  assert.equal(git('rev-parse', 'HEAD'), current)
  git('commit', '-am', 'feat: complete')
  assert.match(git('show', '-s', '--format=%B'), /^Proof-CI: v2\.unit\./m)
})

test('agent preparation and the commit hook share only a matching tree result', t => {
  const { proof, git, write, exec, cwd } = fixture(t, true)
  proof('install', '--base', 'main')
  write('feature.txt', 'first')
  git('add', 'feature.txt')
  const before = git('rev-parse', 'HEAD')
  const result = JSON.parse(proof('prepare'))
  assert.deepEqual(result.checks, [{ name: 'unit', reused: false }])
  assert.equal(git('rev-parse', 'HEAD'), before)
  assert.deepEqual(JSON.parse(proof('prepare')).checks, [{ name: 'unit', reused: true }])
  exec('git', ['commit', '-m', 'feat: use prepared tree'], { FAIL_CHECK: '1' })
  assert.equal(JSON.parse(proof('status')).ok, true)
  assert.equal(git('rev-parse', 'HEAD^{tree}'), result.tree)
  write('feature.txt', 'second')
  git('add', 'feature.txt')
  const failed = exec(process.execPath, [cli, 'prepare'], { FAIL_CHECK: '1' }, cwd, 1)
  assert.equal(JSON.parse(failed).ok, false)
  git('commit', '-m', 'feat: complete second change')
  git('switch', 'main')
  exec('git', ['merge', '--no-ff', 'feature', '-m', 'chore: merge feature'], { FAIL_CHECK: '1' })
  assert.doesNotMatch(git('show', '-s', '--format=%B'), /Proof-CI:/)
})

test('a hook whose Node or CLI was removed defers to CI without blocking the commit', t => {
  const { proof, git, write, cwd } = fixture(t, true)
  const hook = join(cwd, '.git', 'hooks', 'commit-msg')
  proof('install', '--base', 'main')
  const installed = readFileSync(hook, 'utf8')
  const [node, script] = [process.execPath, cli].map(path => path.replaceAll('\\', '/'))
  for (const [index, path] of [node, script].entries()) {
    assert.ok(installed.includes(path))
    writeFileSync(hook, installed.replaceAll(path, path + '.removed'))
    write('feature.txt', 'removed ' + index)
    git('commit', '-am', 'feat: commit after an upgrade')
    assert.equal(git('show', 'HEAD:feature.txt'), 'removed ' + index)
    assert.doesNotMatch(git('show', '-s', '--format=%B'), /Proof-CI:/)
  }
  writeFileSync(hook, installed)
  proof('install', '--base', 'main')
  write('feature.txt', 'restored')
  git('commit', '-am', 'feat: commit after reinstalling')
  assert.match(git('show', '-s', '--format=%B'), /^Proof-CI: v2\.unit\./m)
})

test('failed checks invalidate the cached receipt and changed policies cannot authorize themselves', t => {
  const { exec, cwd, git, proof, write } = fixture(t)
  const args = ['unit', '--base', 'main']
  const fail = (command, extra) => exec(process.execPath, [cli, command, ...args], extra, cwd, 1)
  proof('run', ...args)
  assert.equal(fail('run', { FAIL_CHECK: '1' }), '')
  assert.equal(fail('marker'), '')
  write('feature.txt', 'pending')
  assert.equal(fail('run'), '')
  write('.proof-ci.json', readFileSync(join(cwd, '.proof-ci.json'), 'utf8') + '\n')
  git('commit', '-am', 'chore: change policy')
  assert.equal(fail('run'), '')
})

test('a linked worktree hook lets tests initialize their own Git repository', t => {
  const { root, cwd, proof, git, exec } = fixture(t, true)
  const linked = join(root, 'linked')
  git('worktree', 'add', '-b', 'linked', linked, 'HEAD')
  proof('install', '--base', 'main')
  writeFileSync(join(linked, 'nested.test.js'), `
    const { execFileSync } = require('node:child_process')
    const { mkdtempSync, rmSync } = require('node:fs')
    const dir = mkdtempSync(require('node:path').join(require('node:os').tmpdir(), 'proof-nested-'))
    const git = (...args) => execFileSync('git', ['-C', dir, ...args], { encoding: 'utf8' }).trim()
    try {
      if (process.env.GIT_DIR || process.env.GIT_INDEX_FILE) throw Error('inherited hook repository')
      git('init', '--quiet')
      if (git('rev-parse', '--is-inside-work-tree') !== 'true') throw Error('missing nested repository')
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  `)
  exec('git', ['add', 'nested.test.js'], {}, linked)
  exec('git', ['commit', '-m', 'test: exercise nested Git'], {}, linked)
  assert.equal(git('rev-parse', '--is-bare-repository'), 'false')
  assert.equal(git('status', '--porcelain'), '')
  assert.match(exec('git', ['log', '-1', '--format=%B'], {}, linked), /^Proof-CI: v2/m)
  assert.equal(exec('git', ['status', '--porcelain'], {}, cwd), '')
})
