import assert from 'node:assert/strict'
import { generateKeyPairSync } from 'node:crypto'
import { execFileSync, spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { setTimeout as sleep } from 'node:timers/promises'
import { fileURLToPath } from 'node:url'
import { encodeKey, environment } from '../src/policy.js'
import { bundle, checkedDeployment, failureDetail, missingSize, nextAppId, nextDigest } from '../src/preview-local.js'
import { announce, attest, coordinate, handle, image, policy, policyFile, preview, verifyArtifact } from '../src/preview.js'

const { privateKey, publicKey } = generateKeyPairSync('ed25519')
const repo = { full_name: 'org/demo', id: 123 }
const data = { image, builder: 'static', version: 1, repository: repo.full_name, projectName: 'demo', projectId: 'prj_demo',
  teamId: 'team_demo', prefix: 'preview/', builders: [{ publicKey: encodeKey(publicKey), ...environment() }] }
const config = policy(JSON.stringify(data))
const pr = { number: 7, state: 'open', draft: true,
  base: { repo, ref: 'main', sha: 'a'.repeat(40) },
  head: { repo, ref: 'preview/demo', sha: 'b'.repeat(40) } }
const local = { id: 'dpl_abc', url: 'https://demo-abc.vercel.app', readyState: 'READY',
  target: null, digest: 'a'.repeat(64) }
const deployment = { ...local, team: { id: config.teamId }, projectId: config.projectId, url: 'demo-abc.vercel.app',
  meta: { proofDigest: local.digest } }
const source = { ...deployment, id: 'dpl_xyz', url: 'demo-xyz.vercel.app',
  gitSource: { type: 'github', repoId: repo.id, sha: pr.head.sha } }

test('preview signature binds the candidate, policy, deployment and static manifest', () => {
  const time = 1800000000
  const status = attest(config, pr, local, 0, privateKey, time)
  assert.ok(status.description.length <= 140)
  assert.equal(verifyArtifact(config, pr, status, time), local.url)
  assert.equal(checkedDeployment(config, local, deployment, local.digest).url, local.url)
  for (const suffix of ['other', '.vercel.app', '000']) {
    assert.throws(() => verifyArtifact(config, pr, { ...status, target_url: status.target_url + suffix }, time))
  }
  for (const changes of [{ team: { id: 'another' } }, { id: 'dpl_other' }, { projectId: 'prj_other' }, { readyState: 'ERROR' },
    { target: 'production' }, { url: 'other.vercel.app' }, { meta: { proofDigest: 'b'.repeat(64) } }]) {
    assert.throws(() => checkedDeployment(config, local, { ...deployment, ...changes }, local.digest))
  }
  for (const changes of [{ number: 8 }, { base: { sha: pr.head.sha } },
    { head: { ...pr.head, sha: pr.base.sha } }, { head: { ...pr.head, ref: 'preview/other' } }]) {
    assert.throws(() => verifyArtifact(config, { ...pr, ...changes }, status, time))
  }
  const changed = policy(JSON.stringify({ ...data, teamId: 'team_other' }))
  assert.throws(() => verifyArtifact(changed, pr, status, time))
  for (const now of [time - 1, time + 600]) assert.throws(() => verifyArtifact(config, pr, status, now))
  assert.throws(() => policy(JSON.stringify({ ...data, prefix: '**/' })))
  assert.throws(() => policy(JSON.stringify({ ...data, allowProduction: true })))
})

// Changing the four unused bits of the last character leaves the decoded bytes the same.
function alias(description) {
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_'
  const changed = description.slice(0, -1) + alphabet[alphabet.indexOf(description.at(-1)) + 1]
  const bytes = text => Buffer.from(text.split('.').at(-1), 'base64url')
  assert.notEqual(changed, description)
  assert.deepEqual(bytes(changed), bytes(description))
  return changed
}

test('preview evidence accepts only the encoding that signing produces', async () => {
  const time = 1800000000
  const status = attest(config, pr, local, 0, privateKey, time)
  assert.throws(() => verifyArtifact(config, pr, { ...status, description: alias(status.description) }, time),
    /Invalid artifact signature/)
  assert.throws(() => verifyArtifact(config, pr, { ...status, description: status.description.replace('v1.0.', 'v1.00.') }, time),
    /Malformed artifact receipt/)
  const announced = announce(config, pr, 0, privateKey)
  for (const [description, mode] of [[announced.description, 'Local'], [alias(announced.description), 'Hosted'],
    [announced.description.replace('building.0.', 'building.00.'), 'Hosted']]) {
    assert.equal((await coordinate(config, pr, provider(pr, [{ ...announced, description }]))).mode, mode)
  }
})

test('rejected artifacts and deployments name the reason', () => {
  const time = 1800000000
  const status = attest(config, pr, local, 0, privateKey, time)
  const verify = (changes, now = time) => () => verifyArtifact(config, pr, { ...status, ...changes }, now)
  assert.throws(verify({ state: 'pending' }), /Expected a successful artifact status/)
  assert.throws(verify({ description: null }), /Malformed artifact receipt/)
  assert.throws(verify({ target_url: local.url }), /Malformed artifact link/)
  assert.throws(verify({ description: status.description.replace('v1.0.', 'v1.1.') }), /Unknown artifact builder/)
  assert.throws(verify({}, time + 600), /Stale or future artifact receipt/)
  assert.throws(() => checkedDeployment(config, local, { ...deployment, projectId: 'other', target: 'production' },
    local.digest), { message: 'Unexpected deployment: project, target' })
})

test('worker failure details omit command arguments, output and response bodies', () => {
  const failure = action => {
    try { action() } catch (error) { return failureDetail(error) }
    assert.fail('expected a failure')
  }
  const script = 'console.error("secret-output"); process.exit(3)'
  const command = failure(() => execFileSync('node', ['-e', script, 'secret-argument'], { stdio: 'pipe' }))
  assert.equal(command, 'node exited with status 3')
  assert.equal(failure(() => JSON.parse('secret-body')), 'Invalid JSON')
  assert.match(failure(() => execFileSync('proof-ci-missing-command')), /ENOENT/)
  assert.equal(failure(() => { throw new Error('Missing\n dist/index.html') }), 'Missing dist/index.html')
})

function provider(live = pr, evidence = [], built = source) {
  const comments = []
  const statuses = []
  const builds = []
  const candidate = 'c'.repeat(40)
  const tree = { sha: 'd'.repeat(40) }
  const api = {
    live, comments, statuses, builds, evidence, candidate,
    callback: { sha: candidate, context: 'Vercel' },
    github(path, body, method) {
      if (path === '/pulls/7') return api.live
      if (path === '/commits/' + pr.head.sha + '/pulls?per_page=100') return [api.live]
      if (path === '/git/commits/' + candidate) {
        return { sha: candidate, tree, message: builds[0].message, parents: [{ sha: pr.head.sha }] }
      }
      if (path === '/git/commits/' + pr.head.sha) return { sha: pr.head.sha, tree }
      if (path === '/git/commits') {
        builds.push(body)
        return { sha: candidate, tree: built === source ? tree : { sha: pr.head.sha }, parents: [{ sha: pr.head.sha }] }
      }
      if (path === '/git/refs') {
        assert.match(body.ref, /^refs\/heads\/proof-ci-hosted\/7-/)
        assert.equal(body.sha, candidate)
        api.ref = body.ref.slice(5)
        return
      }
      if (path === '/git/matching-refs/' + api.ref) {
        return api.deleted ? [] : [{ ref: 'refs/' + api.ref, object: { sha: api.tip ?? candidate } }]
      }
      if (path === '/git/refs/' + api.ref && method === 'DELETE') { api.deleted = true; return }
      const creator = { login: 'vercel[bot]' }
      if (path === '/deployments?sha=' + candidate + '&environment=Preview') {
        return api.failed ? [] : [{ id: 5, sha: candidate, environment: 'Preview', creator: api.creator ?? creator }]
      }
      if (path === '/deployments/5/statuses') return [{ creator, state: 'success', environment_url: 'https://' + built.url }]
      if (path === '/commits/' + candidate + '/statuses?per_page=100') {
        return api.failed ? [{ creator, state: 'failure', context: 'Vercel' }] : []
      }
      if (path.startsWith('/commits/')) return [...statuses].reverse().concat(evidence)
      if (path === '/statuses/' + pr.head.sha) {
        return statuses.push({ ...body, creator: { login: 'github-actions[bot]' } })
      }
      if (path === '/issues/7/comments?per_page=100') return comments
      if (path === '/issues/7/comments') return comments.push({ ...body, user: { login: 'github-actions[bot]' }, id: 4 })
      if (path === '/issues/comments/4' && method === 'PATCH') return Object.assign(comments[0], body)
      assert.fail(path)

    }
  }
  return api
}

test('draft reuses local URL, ready on the identical SHA requires fresh hosted source and updates one comment', async () => {
  const api = provider(pr, [attest(config, pr, local, 0, privateKey)])
  assert.equal((await coordinate(config, pr, api)).url, local.url)
  assert.equal(api.statuses.at(-1).context, preview)
  assert.equal(api.builds.length, 0)
  api.live = { ...pr, draft: false }
  const started = await coordinate(config, api.live, api, 'ready_for_review')
  assert.equal(started.state, 'pending')
  assert.equal(api.deleted, undefined)
  api.creator = { login: 'not-vercel' }
  assert.equal((await coordinate(config, api.live, api, 'ready_for_review')).candidate, started.candidate)
  api.creator = undefined
  const ready = await handle(config, 'status', api.callback, api)
  assert.equal(ready.url, 'https://' + source.url)
  assert.equal(api.statuses.at(-1).context, preview)
  assert.equal(api.comments.length, 1)
  assert.match(api.comments[0].body, /Hosted preview.*demo-xyz/)
  assert.equal(api.builds.length, 1)
  assert.deepEqual(api.builds[0].parents, [pr.head.sha])
  assert.equal(api.builds[0].tree, 'd'.repeat(40))
  assert.equal(api.deleted, true)
  assert.equal(api.builds[0].target, undefined)
})

test('missing and invalid evidence fall back, forks and unrelated branches do nothing', async () => {
  for (const evidence of [[], [{ ...attest(config, pr, local, 0, privateKey), description: 'fake' }]]) {
    const api = provider(pr, evidence)
    await coordinate(config, pr, api)
    assert.equal(api.statuses.at(-1).state, 'pending')
    await handle(config, 'status', api.callback, api)
    assert.equal(api.builds.length, 1)
    assert.equal(api.statuses.at(-1).target_url, 'https://' + source.url)
  }
  for (const head of [{ ...pr.head, repo: null }, { ...pr.head, repo: { full_name: 'fork/demo' } },
    { ...pr.head, ref: 'other' }]) {
    assert.equal((await coordinate(config, { ...pr, head }, {})).state, 'ignored')
  }
})

test('signed worker releases the runner, receipt resumes once and survives duplicate events', async () => {
  const api = provider(pr, [announce(config, pr, 0, privateKey)])
  assert.deepEqual(await coordinate(config, pr, api), { state: 'pending', mode: 'Local' })
  assert.equal(api.builds.length, 0)
  const event = { sha: pr.head.sha, context: 'Proof CI / artifact' }
  api.evidence.unshift(attest(config, pr, local, 0, privateKey))
  assert.equal((await handle(config, 'status', event, api))[0].url, local.url)
  assert.equal((await handle(config, 'status', event, api))[0].state, 'ignored')
  assert.equal(api.statuses.length, 2)
  assert.equal(api.comments.length, 1)
  assert.equal(api.builds.length, 0)
})

test('deferred signatures cannot be forged by relabeling an announcement', async () => {
  const status = announce(config, pr, 0, privateKey)
  const api = provider(pr, [status])
  await coordinate(config, pr, api)
  const event = { sha: pr.head.sha, context: preview }
  api.evidence.unshift({ ...status, description: status.description.replace('building', 'deferred') })
  assert.equal((await handle(config, 'status', event, api))[0].mode, 'Local')
  api.evidence.unshift(announce(config, pr, 0, privateKey, undefined, 'deferred'))
  assert.equal((await handle(config, 'status', event, api))[0].mode, 'Hosted')
  assert.equal(api.builds.length, 1)
  api.failed = true
  await assert.rejects(handle(config, 'status', api.callback, api), /source build failed/)
  assert.equal(api.statuses.at(-1).state, 'failure')
  assert.equal(api.deleted, true)
})

test('manual dispatch can recover a lost callback and expired claims fall back immediately', async () => {
  for (const age of [0, 241]) {
    const api = provider(pr, [announce(config, pr, 0, privateKey, Math.floor(Date.now() / 1000) - age)])
    await coordinate(config, pr, api)
    assert.equal(api.builds.length, age ? 1 : 0)
    const event = { inputs: { pr: '7' } }
    if (!age) await handle(config, 'workflow_dispatch', event, api)
    api.creator = { login: 'unexpected' }
    assert.equal((await handle(config, 'status', api.callback, api)).state, 'pending')
    api.creator = undefined
    assert.equal((await handle(config, 'workflow_dispatch', event, api)).state, 'success')
    assert.equal(api.builds.length, 1)
  }
})

test('force-push suppresses stale callbacks, protects moved refs and wrong hosted SHA fails', async () => {
  for (const moved of [true, false]) {
    const api = provider()
    await coordinate(config, pr, api)
    if (moved) api.tip = pr.base.sha
    api.live = { ...pr, head: { ...pr.head, sha: pr.base.sha } }
    assert.equal((await handle(config, 'status', api.callback, api)).state, 'superseded')
    assert.equal(!!api.deleted, !moved)
    assert.equal(api.statuses.at(-1).state, 'pending')
  }
  const ready = { ...pr, draft: false }
  const wrong = provider(ready, [], { ...source, gitSource: { ...source.gitSource, sha: pr.base.sha } })
  await assert.rejects(coordinate(config, ready, wrong), /Wrong acceptance commit/)
  assert.equal(wrong.statuses.at(-1).state, 'failure')
})

test('missing upload size is measured only from CLI progress', () => {
  assert.equal(missingSize('Uploading [====] (41.1MB/164.5MB)'), '164.5MB')
  assert.equal(missingSize('Uploading [   ] (0.0B/83KB)'), '83KB')
  assert.equal(missingSize('Ready'), null)
})

function directory(t) {
  const root = mkdtempSync(join(tmpdir(), 'proof-preview-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  return root
}

test('upload contains only fresh browser files and rejects links, secrets and native libraries', t => {
  const root = directory(t)
  const dist = join(root, 'dist')
  mkdirSync(dist)
  writeFileSync(join(dist, 'index.html'), 'hello')
  const digest = bundle(dist, join(root, 'upload'))
  writeFileSync(join(dist, 'index.html'), 'changed')
  assert.notEqual(bundle(dist, join(root, 'second')), digest)
  for (const name of ['.env', 'private.pem', 'binary.node']) {
    writeFileSync(join(dist, name), 'test')
    assert.throws(() => bundle(dist, join(root, name)))
    rmSync(join(dist, name))
  }
  if (process.platform !== 'win32') {
    symlinkSync(join(dist, 'index.html'), join(dist, 'link'))
    assert.throws(() => bundle(dist, join(root, 'links')))
  }
})

test('Next app identity separates public assets from code, builder and policy changes', t => {
  const cwd = directory(t)
  const git = (...args) => execFileSync('git', args, { cwd, encoding: 'utf8' }).trim()
  const before = process.cwd()
  for (const name of ['GIT_DIR', 'GIT_WORK_TREE', 'GIT_INDEX_FILE', 'GIT_COMMON_DIR']) {
    if (process.env[name]) {
      const value = process.env[name]
      delete process.env[name]
      t.after(() => { process.env[name] = value })
    }
  }
  process.chdir(cwd)
  try {
    git('init', '-b', 'main')
    mkdirSync('public')
    function tree(path, value) {
      writeFileSync(path, value)
      git('add', '.')
      return git('write-tree')
    }
    tree('package-lock.json', 'a')
    const first = nextAppId(tree('public/file', '1'), 'linux', config.hash)
    const second = tree('public/file', '2')
    assert.equal(nextAppId(second, 'linux', config.hash), first)
    assert.notEqual(nextAppId(second, 'other', config.hash), first)
    assert.notEqual(nextAppId(second, 'linux', 'other'), first)
    assert.notEqual(nextAppId(tree('package-lock.json', 'b'), 'linux', config.hash), first)
  } finally {
    process.chdir(before)
  }
})

test('standalone Next.js previews allow internal links and reject external links and production targets', t => {
  const dir = directory(t)
  const file = join(dir, 'builds.json')
  const spec = { target: 'preview', cliVersion: '52.0.0', builds: [{ use: '@vercel/next' }] }
  writeFileSync(file, JSON.stringify(spec))
  writeFileSync(join(dir, 'config.json'), '{"version":3}')
  assert.equal(nextDigest(dir).length, 64)
  writeFileSync(file, JSON.stringify({ ...spec, target: 'production' }))
  assert.throws(() => nextDigest(dir), /Next.js preview/)
  if (process.platform === 'win32') return
  writeFileSync(file, JSON.stringify(spec))
  symlinkSync('config.json', join(dir, 'alias'))
  assert.equal(nextDigest(dir).length, 64)
  symlinkSync('..', join(dir, 'escape'))
  assert.throws(() => nextDigest(dir), /External/)
})

test('installed hook builds only the pushed commit and posts verifiable evidence for an agent',
  { skip: process.platform === 'win32', timeout: 30000 }, async t => {
    const root = directory(t)
    const cwd = join(root, 'app')
    mkdirSync(cwd)
    const env = { ...process.env, PATH: root + ':' + process.env.PATH, PROOF_CI_KEY: join(root, 'private.pem'),
      GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: join(root, 'none'), TEST_ROOT: root }
    for (const name of ['GIT_DIR', 'GIT_WORK_TREE', 'GIT_INDEX_FILE', 'GIT_COMMON_DIR', 'NODE_TEST_CONTEXT']) delete env[name]
    const cli = fileURLToPath(new URL('../bin/proof-ci.js', import.meta.url))
    const git = (...args) => execFileSync('git', args, { cwd, env, encoding: 'utf8' }).trim()
    const proof = (...args) => JSON.parse(execFileSync(process.execPath, [cli, 'preview', ...args], { cwd, env }))
    const write = (file, value) => writeFileSync(join(cwd, file), value)
    git('init', '-b', 'main')
    git('config', 'user.name', 'Fixture')
    git('config', 'user.email', 'test@example.invalid')
    const url = 'git@github.com:org/demo.git'
    // Route a real push to an isolated bare repository without using the network.
    git('init', '--bare', join(root, 'remote.git'))
    env.GIT_SSH = join(root, 'fixture-ssh')
    env.GIT_SSH_VARIANT = 'ssh'
    delete env.GIT_SSH_COMMAND
    writeFileSync(env.GIT_SSH, '#!/bin/sh\nexec git-receive-pack "$TEST_ROOT/remote.git"\n', { mode: 0o755 })
    git('remote', 'add', 'origin', url)
    mkdirSync(join(cwd, '.vercel'))
    write('.vercel/project.json', JSON.stringify({ projectId: data.projectId, orgId: data.teamId, projectName: 'demo' }))
    write('.gitignore', '.vercel\n')
    write('package.json', JSON.stringify({ name: 'demo', version: '1.0.0', scripts: { build: 'node build.cjs' } }))
    write('package-lock.json', JSON.stringify({ name: 'demo', version: '1.0.0', lockfileVersion: 3, packages: {} }))
    write('build.cjs', `const fs = require('fs')
      if (process.env.PROOF_CI_KEY || process.env.TEST_ROOT) process.exit(1)
      fs.mkdirSync('dist')
      fs.copyFileSync('page', 'dist/index.html')`)
    assert.ok(proof('init').ok)
    git('add', '.')
    git('commit', '-m', 'feat: preview setup')
    git('update-ref', 'refs/remotes/origin/main', 'HEAD')
    proof('enable')
    assert.deepEqual(JSON.parse(readFileSync(join(cwd, 'vercel.json'))).git.deploymentEnabled, { 'preview/**': false })
    git('add', '.')
    git('commit', '-m', 'feat: route previews')
    git('update-ref', 'refs/remotes/origin/main', 'HEAD')
    const base = git('rev-parse', 'HEAD')
    const { hook } = proof('install')
    git('switch', '-c', pr.head.ref)
    write('page', 'committed')
    git('add', '.')
    git('commit', '-m', 'feat: page')
    const head = git('rev-parse', 'HEAD')
    write('page', 'dirty')
    const live = { ...pr, head: { ...pr.head, sha: head }, base: { ...pr.base, sha: base } }
    if (!process.env.PROOF_CI_TEST_DOCKER) {
      writeFileSync(join(root, 'docker'), `#!/bin/sh
        set -eu
        for arg in "$@"; do
          case "$arg" in
            type=bind,src=*,dst=/app) dir=\${arg#type=bind,src=}; cd "\${dir%,dst=/app}";;
          esac
        done
        test -f build.cjs
        env -i HOME="$PWD" PATH="$PATH" sh -ec 'npm ci --no-audit --no-fund && npm run build'`,
      { mode: 0o755 })
    }
    writeFileSync(join(root, 'gh'), `#!/usr/bin/env node
      const fs = require('fs')
      if (process.argv.includes('--input')) {
        const body = fs.readFileSync(0)
        if (process.env.MODE === 'offline' && JSON.parse(body).description.startsWith('deferred.')) process.exit(1)
        if (JSON.parse(body).description.startsWith('deferred.')) fs.writeFileSync(process.env.TEST_ROOT+'/failure', body)
        if (JSON.parse(body).state === 'success') fs.writeFileSync(process.env.TEST_ROOT+'/status', body)
        console.log('{}')
      } else console.log(JSON.stringify(process.argv.at(-1).includes('/pulls?') ?
        [${JSON.stringify(live)}] : [{context:'Proof CI / preview', state:'success', creator:{login:'github-actions[bot]'},
        description:'Local preview',target_url:'${local.url}'}]))`, { mode: 0o755 })
    writeFileSync(join(root, 'vercel'), `#!/usr/bin/env node
      const fs = require('fs')
      if (process.argv[2] === 'api') {
        console.log(JSON.stringify({ ...${JSON.stringify(deployment)},meta:{proofDigest:fs.readFileSync(process.env.TEST_ROOT+'/digest','utf8')}}))
        process.exit(0)
      }
      const archive = process.argv.includes('--archive=tgz')
      if (process.env.MODE === 'limit' && !archive) {
        console.error('Try using \`--archive=tgz\` to limit the amount of files you upload.')
        process.exit(1)
      }
      if (['error', 'offline'].includes(process.env.MODE)) {
        fs.appendFileSync(process.env.TEST_ROOT + '/attempts', 'x')
        console.error('secret-output')
        process.exit(1)
      }
      console.error('Uploading [==] (9B/9B)')
      if (!process.argv.includes('--prebuilt') || process.argv.includes('--prod') || archive !== (process.env.MODE === 'limit') ||
          fs.readFileSync('.vercel/output/static/index.html','utf8') !== 'committed') process.exit(1)
      fs.writeFileSync(process.env.TEST_ROOT + '/digest', process.argv.at(-1).split('=')[1])
      console.log(JSON.stringify({deployment:{id:'dpl_abc',url:'${local.url}',readyState:'READY',target:null}}))`, { mode: 0o755 })
    git('push', 'origin', 'HEAD:refs/heads/' + pr.head.ref)
    assert.equal(git('--git-dir=' + join(root, 'remote.git'), 'rev-parse', pr.head.ref), head)
    const status = join(root, 'status')
    for (let i = 0; i < 150 && !existsSync(status); i++) await sleep(100)
    assert.ok(existsSync(status), 'missing worker evidence')
    const installed = policy(readFileSync(join(cwd, policyFile)))
    assert.equal(verifyArtifact(installed, live, JSON.parse(readFileSync(status))), local.url)
    const result = proof('status')
    assert.equal(result.url, local.url)
    assert.equal(result.worker.state, 'submitted')
    assert.equal(result.worker.missingSize, '9B')
    assert.equal(result.worker.strategy, 'files')
    assert.ok(result.worker.buildMs >= 0 && result.worker.uploadMs >= 0)
    env.MODE = 'limit'
    execFileSync(process.execPath, [cli, 'preview', 'worker', pr.head.ref, head], { cwd, env })
    assert.equal(proof('status').worker.strategy, 'archive-fallback')
    env.MODE = 'error'
    execFileSync(process.execPath, [cli, 'preview', 'worker', pr.head.ref, head], { cwd, env })
    const failed = proof('status').worker
    assert.equal(failed.reason, 'upload_failed')
    assert.equal(failed.detail, 'vercel deploy exited with status 1')
    assert.equal(readFileSync(join(root, 'attempts'), 'utf8'), 'x')
    assert.match(JSON.parse(readFileSync(join(root, 'failure'))).description, /^deferred\./)
    // A failure to post the fallback notice must not replace the original reason.
    env.MODE = 'offline'
    execFileSync(process.execPath, [cli, 'preview', 'worker', pr.head.ref, head], { cwd, env })
    assert.equal(proof('status').worker.detail, 'vercel deploy exited with status 1')
    proof('uninstall')
    writeFileSync(hook, 'custom hook')
    assert.equal(spawnSync(process.execPath, [cli, 'preview', 'install'], { cwd, env }).status, 1)
    assert.equal(readFileSync(hook, 'utf8'), 'custom hook')
  })
