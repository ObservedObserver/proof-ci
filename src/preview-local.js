import { execFileSync, spawn, spawnSync } from 'node:child_process'
import { lstatSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, readlinkSync, realpathSync, renameSync,
  rmSync, unlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, isAbsolute, join, resolve, sep } from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'
import { fileURLToPath } from 'node:url'
import { commit, git } from './git.js'
import { ensureKey, readKey } from './local.js'
import { environment, sha256 } from './policy.js'
import { announce, attest, eligible, image, nextImage, policy, policyFile, preview } from './preview.js'

/**
 * @typedef {import('./preview.js').PreviewPolicy} PreviewPolicy
 * @typedef {import('./preview.js').PullRequest} PullRequest
 * @typedef {import('./preview.js').Status} Status
 * @typedef {import('./preview.js').Deployment} Deployment
 * @typedef {import('./preview.js').Builder} Builder
 * @typedef {{ buildMs?: number, uploadMs?: number, strategy?: string, missingSize?: string | null }} Metrics
 * @typedef {(state: string, reason?: string, detail?: string) => void} Report
 */
const cli = fileURLToPath(new URL('../bin/proof-ci.js', import.meta.url))
const workflow = '.github/workflows/proof-ci-preview.yml'
const runtime = '.github/proof-ci/preview.mjs'
/** @param {string} path */
const entry = path => lstatSync(path, { throwIfNoEntry: false })
/** @param {unknown} value */
const json = value => JSON.stringify(value, null, 2) + '\n'
/** @param {string} path */
const readJson = path => JSON.parse(readFileSync(path, 'utf8'))
/** @returns {Builder} */
const builder = () => ({ publicKey: ensureKey(), ...environment() })

/**
 * @param {Builder | undefined} approved
 * @param {Builder} candidate
 */
function sameBuilder(approved, candidate) {
  return approved?.publicKey === candidate.publicKey && approved.platform === candidate.platform &&
    approved.arch === candidate.arch && approved.node === candidate.node
}

// Docker must write output as the invoking user. Installation already rejects Windows.
function user() {
  if (!process.getuid || !process.getgid) throw new Error('Local previews require a POSIX builder')
  return process.getuid() + ':' + process.getgid()
}

/**
 * @param {string} repository
 * @param {string} prefix
 */
function setup(repository, prefix, type = 'static') {
  const { projectId, orgId: teamId, projectName } = readJson('.vercel/project.json')
  const bytes = json({ version: 1, repository, prefix, projectId, teamId, projectName,
    builder: type, image: type === 'nextjs' ? nextImage : image, builders: [builder()] })
  policy(bytes)
  for (const path of ['.github', dirname(workflow), dirname(runtime)]) {
    const existing = entry(path)
    if (existing && !existing.isDirectory()) throw new Error('Unsafe directory ' + path)
  }
  for (const path of [policyFile, workflow, runtime]) {
    if (entry(path)) throw new Error('Already exists ' + path)
  }
  const template = readFileSync(new URL('../examples/vercel-preview.yml', import.meta.url), 'utf8')
  mkdirSync(dirname(workflow), { recursive: true })
  mkdirSync(dirname(runtime), { recursive: true })
  writeFileSync(workflow, template.replace("'preview/'", "'" + prefix + "'"), { flag: 'wx' })
  writeFileSync(runtime, readFileSync(new URL('./preview.js', import.meta.url)), { flag: 'wx' })
  writeFileSync(policyFile, bytes, { flag: 'wx' })
  return { files: [policyFile, workflow, runtime], next: 'Review the trusted workflow and merge before enabling' }
}

function basePolicy() {
  const base = commit('refs/remotes/origin/main')
  const bytes = execFileSync('git', ['--no-replace-objects', 'cat-file', 'blob', base + ':' + policyFile],
    { maxBuffer: 65536, stdio: ['ignore', 'pipe', 'pipe'] })
  return { config: policy(bytes), base }
}

/** @param {PreviewPolicy} config */
function enable(config) {
  const path = 'vercel.json'
  const file = entry(path)
  if (entry('vercel.ts') || (file && (!file.isFile() || file.nlink !== 1))) throw new Error('Review Vercel config manually')
  const data = file ? readJson(path) : {}
  if (!data || Array.isArray(data) || typeof data !== 'object' ||
      (Object.hasOwn(data, 'git') && (!data.git || typeof data.git !== 'object' || Array.isArray(data.git))) ||
      data.git?.deploymentEnabled !== undefined || data.github?.enabled !== undefined) {
    throw new Error('Merge the deploymentEnabled rule manually')
  }
  data.git = { ...data.git, deploymentEnabled: { [config.prefix + '**']: false } }
  writeFileSync(path, json(data), { flag: file ? 'w' : 'wx' })
  return { files: [path], next: 'Review and merge the branch rule' }
}

function paths() {
  const common = resolve(git('rev-parse', '--git-common-dir'))
  return { hook: join(common, 'hooks', 'pre-push'), settings: join(common, 'proof-ci', 'preview.json') }
}

/** @param {PreviewPolicy} config */
function install(config) {
  const { hook, settings } = paths()
  const candidate = builder()
  const index = config.builders.findIndex(b => sameBuilder(b, candidate))
  if (index < 0) throw new Error('Request preview builder review and reinstall: ' + JSON.stringify(candidate))
  if (process.platform === 'win32') throw new Error('Local previews require a POSIX builder')
  if (resolve(git('rev-parse', '--git-path', 'hooks/pre-push')) !== hook ||
      entry(dirname(hook))?.isSymbolicLink() || entry(hook) || entry(settings)) {
    throw new Error('Existing or custom pre-push hook left untouched. Uninstall before reinstalling.')
  }
  /** @param {string} value */
  const quote = value => "'" + value.replaceAll("'", "'\\''") + "'"
  const script = '#!/bin/sh\n# Managed by Proof CI Preview\n' +
    quote(process.execPath) + ' ' + quote(cli) + ' preview push "$@" || exit 0\n'
  mkdirSync(dirname(hook), { recursive: true })
  mkdirSync(dirname(settings), { recursive: true })
  writeFileSync(settings, json({ hash: config.hash, index, hookHash: sha256(script) }), { flag: 'wx' })
  writeFileSync(hook, script, { flag: 'wx', mode: 0o755 })
  return { hook, prefix: config.prefix }
}

function uninstall() {
  const { hook, settings } = paths()
  if (!entry(hook)?.isFile() || sha256(readFileSync(hook)) !== readJson(settings).hookHash) {
    throw new Error('Refusing to remove modified pre-push hook')
  }
  unlinkSync(hook)
  unlinkSync(settings)
  return { removed: true }
}

/**
 * @param {PreviewPolicy} config
 * @param {string} remote
 * @param {string} url
 */
function push(config, remote, url) {
  if (remote !== 'origin' || !['https://github.com/', 'git@github.com:', 'ssh://git@github.com/']
    .some(prefix => [config.repository, config.repository + '.git'].includes(url.slice(prefix.length)) &&
      url.startsWith(prefix))) return
  for (const line of readFileSync(0, 'utf8').trim().split('\n')) {
    const [, head, ref] = line.split(' ')
    if (!ref?.startsWith('refs/heads/' + config.prefix) || !/^(?!0{40})[a-f0-9]{40}$/.test(head)) continue
    const child = spawn(process.execPath, [cli, 'preview', 'worker', ref.slice(11), head], {
      stdio: 'ignore', detached: true
    })
    child.unref()
  }
}

/**
 * @param {string} bin
 * @param {string[]} args
 * @param {{ cwd?: string, env?: NodeJS.ProcessEnv, input?: string, timeout?: number, stdio?: 'ignore' }} options
 */
function run(bin, args, options = {}) {
  return execFileSync(bin, args, {
    stdio: ['pipe', 'pipe', 'pipe'], encoding: 'utf8', timeout: 15000, ...options
  })?.trim()
}

/**
 * @param {PreviewPolicy} config
 * @param {string} path
 * @param {unknown} [body]
 */
function github(config, path, body) {
  const args = ['api', '--hostname', 'github.com', 'repos/' + config.repository + path]
  if (body) args.push('--input', '-')
  return JSON.parse(run('gh', args, { input: JSON.stringify(body) }))
}

/**
 * @param {PreviewPolicy} config
 * @param {string} branch
 * @param {string} head
 * @returns {PullRequest | undefined}
 */
function findPR(config, branch, head) {
  const filter = encodeURIComponent(config.repository.split('/')[0] + ':' + branch)
  return github(config, '/pulls?state=open&base=main&head=' + filter)
    .find((/** @type {PullRequest} */ pr) => eligible(config, pr) && pr.head.ref === branch && pr.head.sha === head)
}

/** @param {PreviewPolicy} config */
function result(config) {
  const head = commit('HEAD')
  const branch = git('branch', '--show-current')
  const path = progressPath(branch, head)
  const local = entry(path) ? readJson(path) : null
  const worker = local?.head === head ? local : null
  const pr = branch.startsWith(config.prefix) && findPR(config, branch, head)
  if (!pr) return { head, worker, state: 'no_matching_pr' }
  const context = preview
  /** @type {Status[]} */
  const statuses = github(config, '/commits/' + head + '/statuses?per_page=100')
  const status = statuses.find(item => item.context === context && item.creator?.login === 'github-actions[bot]')
  const description = status?.description?.replace(' #' + pr.number + ' ' + pr.base.sha, '')
  if (status?.state === 'success' && (!/^https:\/\/[a-z0-9-]+\.vercel\.app$/.test(status.target_url ?? '') ||
      !['Local preview', 'Hosted preview'].includes(description ?? '') ||
      (!pr.draft && description !== 'Hosted preview'))) return { head, worker, state: 'waiting' }
  return { head, worker, pr: pr.number, context, state: status?.state ?? 'waiting',
    mode: description === 'Local preview' ? 'local' : description === 'Hosted preview' ? 'hosted' : null,
    url: status?.state === 'success' ? status.target_url : null }
}

// Only accept regular browser assets. Construct the Build Output API tree ourselves.
/**
 * @param {string} source
 * @param {string} destination
 */
export function bundle(source, destination) {
  const output = join(destination, '.vercel', 'output')
  /** @type {[file: string, hash: string][]} */
  const manifest = []
  let size = 0
  /**
   * @param {string} dir
   * @param {string} relative
   */
  function visit(dir, relative) {
    if (!lstatSync(dir).isDirectory()) throw new Error('Expected static directory')
    for (const name of readdirSync(dir).sort()) {
      if (name.startsWith('.') || /[\\\x00-\x1f]/.test(name) || /\.(pem|key|node|so|dylib)$/i.test(name)) {
        throw new Error('Unexpected static file ' + JSON.stringify(relative + name))
      }
      const path = join(dir, name)
      const stat = lstatSync(path)
      if (stat.isDirectory()) {
        visit(path, relative + name + '/')
        continue
      }
      size += stat.size
      if (!stat.isFile() || stat.nlink !== 1 || size > 50 * 1024 * 1024 || manifest.length >= 5000) {
        throw new Error('Unsafe or oversized bundle at ' + JSON.stringify(relative + name))
      }
      const bytes = readFileSync(path)
      const file = relative + name
      manifest.push([file, sha256(bytes)])
      const target = join(output, 'static', file)
      mkdirSync(dirname(target), { recursive: true })
      writeFileSync(target, bytes, { flag: 'wx' })
    }
  }
  visit(source, '')
  if (!manifest.some(([name]) => name === 'index.html')) throw new Error('Missing dist/index.html')
  writeFileSync(join(output, 'config.json'), json({ version: 3 }), { flag: 'wx' })
  return sha256(JSON.stringify(manifest))
}

/**
 * @param {string} root
 * @param {string} head
 */
function build(root, head) {
  const archive = join(root, 'source.tar')
  const cwd = join(root, 'app')
  mkdirSync(cwd)
  if (/^(120000|160000) /m.test(git('ls-tree', '-r', head))) throw new Error('Unsupported Git entry')
  git('archive', '--format=tar', '--output=' + archive, head)
  run('tar', ['-xf', archive, '-C', cwd])
  if (entry(join(cwd, 'dist'))) throw new Error('Tracked dist directory')
  // No home directory, Git data, host dependencies or provider credentials in the container.
  run('docker', ['run', '--rm', '--platform=linux/amd64', '--read-only', '--cap-drop=ALL',
    '--security-opt=no-new-privileges', '--pids-limit=512', '--tmpfs=/tmp',
    '--user', user(), '-e', 'HOME=/tmp', '-e', 'CI=true',
    '--mount', 'type=bind,src=' + cwd + ',dst=/app', '-w', '/app', image,
    'timeout', '-k', '5', '120', 'sh', '-ec', 'npm ci --no-audit --no-fund && npm run build'],
  { timeout: 150000, stdio: 'ignore' })
  return join(cwd, 'dist')
}

// A standalone Next build contains aliases between functions and shared traces.
// Resolve every link inside the sealed output before the host CLI reads any file.
/** @param {string} output */
export function nextDigest(output) {
  if (!lstatSync(output).isDirectory()) throw new Error('Invalid build output')
  const root = realpathSync(output)
  /** @type {(string | number)[][]} */
  const manifest = []
  let bytes = 0
  /** @param {string} relative */
  function visit(relative) {
    const path = join(root, relative)
    const stat = lstatSync(path)
    if (stat.isDirectory()) {
      for (const name of readdirSync(path).sort()) visit(join(relative, name))
      return
    }
    if (manifest.length >= 25000 || /(^|\/)(\.git|\.env(?!\.example$)|.*\.(pem|key)$)/.test(relative)) {
      throw new Error('Unexpected Next.js output ' + JSON.stringify(relative))
    }
    if (stat.isSymbolicLink()) {
      const target = readlinkSync(path)
      if (isAbsolute(target) || !resolve(dirname(path), target).startsWith(root + sep) ||
          !realpathSync(path).startsWith(root + sep)) throw new Error('External build link ' + JSON.stringify(relative))
      manifest.push([relative, 'link', target])
      return
    }
    bytes += stat.size
    if (!stat.isFile() || stat.nlink !== 1 || bytes > 1024 ** 3 || stat.size > 100 * 1024 ** 2) {
      throw new Error('Unsafe or oversized Next.js output at ' + JSON.stringify(relative))
    }
    manifest.push([relative, stat.mode & 0o777, sha256(readFileSync(path))])
  }
  visit('')
  const build = readJson(join(root, 'builds.json'))
  const config = readJson(join(root, 'config.json'))
  if (build.target !== 'preview' || build.cliVersion !== '52.0.0' ||
      config.version !== 3 || build.builds?.[0]?.use !== '@vercel/next' || config.crons?.length) {
    throw new Error('Expected a Next.js preview')
  }
  return sha256(JSON.stringify(manifest))
}

// Optional Next.js generateBuildId input for apps whose public/ directory is
// served verbatim. Always rebuild and sign the full output, including assets.
/**
 * @param {string} head
 * @param {string} builderId
 * @param {string} policyHash
 */
export function nextAppId(head, builderId, policyHash) {
  const entries = git('ls-tree', '-z', head).split('\0')
    .filter(line => !/^040000 tree [a-f0-9]+\tpublic$/.test(line))
  return sha256(JSON.stringify(['proof-ci.next-app.v1', builderId, policyHash, entries]))
}

/**
 * @param {PreviewPolicy} config
 * @param {string} root
 * @param {string} head
 * @param {string} cwd
 */
function buildNext(config, root, head, cwd) {
  const input = join(root, 'input')
  const output = join(cwd, '.vercel')
  mkdirSync(input)
  mkdirSync(output, { recursive: true })
  const { projectId, teamId: orgId, projectName } = config
  writeFileSync(join(input, 'project.json'), json({ projectId, orgId, projectName,
    settings: { framework: 'nextjs', nodeVersion: '24.x', installCommand: 'npm ci --no-audit --no-fund' } }))
  // Only literal paths are supported. Avoid expanding unrecognized ignore rules.
  const rules = git('ls-tree', head, '--', '.vercelignore') ?
    git('show', head + ':.vercelignore').split(/\r?\n/).map(v => v.trim()).filter(v => v && !v.startsWith('#')) : []
  if (rules.some(v => !/^[.a-zA-Z0-9_/-]+$/.test(v) || v.includes('..'))) throw new Error('Unsupported ignore rule')
  const excludes = rules.map(v => ':(exclude,literal)' + v.replace(/^\/|\/$/g, ''))
  run('git', ['--no-replace-objects', 'archive', '--output=' + join(input, 'src.tar'), head, '--', '.', ...excludes],
    { timeout: 60000 })
  // The build context is this literal Dockerfile only. Cache the CLI outside the app layer.
  const dockerfile = 'FROM ' + nextImage + '\nRUN npm install --prefix /opt/cli --no-audit --no-fund vercel@52.0.0\n'
  const id = run('docker', ['build', '--platform=linux/amd64', '--quiet', '-'], { input: dockerfile, timeout: 240000 })
  if (!/^sha256:[a-f0-9]{64}$/.test(id)) throw new Error('Invalid builder image')
  const command = [
    'mkdir /tmp/app && cd /tmp/app', 'tar -xf /input/src.tar', 'mkdir .vercel',
    'cp /input/project.json .vercel/project.json',
    '/opt/cli/node_modules/.bin/vercel build --standalone --target preview',
    'cp -a .vercel/output /output/'
  ].join(' && ')
  run('docker', ['run', '--rm', '--platform=linux/amd64', '--cap-drop=ALL', '--security-opt=no-new-privileges',
    '--pids-limit=1024', '--cpus=8', '--user', user(),
    '-e', 'HOME=/tmp', '-e', 'CI=true', '-e', 'VERCEL_ENV=preview', '-e', 'VERCEL=1',
    '-e', 'PROOF_CI_NEXT_APP_ID=' + nextAppId(head, id, config.hash),
    '-e', 'VERCEL_TELEMETRY_DISABLED=1', '-e', 'NEXT_TELEMETRY_DISABLED=1',
    '--mount', 'type=bind,src=' + input + ',dst=/input,readonly',
    '--mount', 'type=bind,src=' + output + ',dst=/output', id,
    'timeout', '-k', '5', '360', 'sh', '-ec', command], { timeout: 380000, stdio: 'ignore' })
  if (readdirSync(output).join() !== 'output') throw new Error('Unexpected files beside output')
  return nextDigest(join(output, 'output'))
}

// Failed commands quote their arguments and output, and JSON errors quote the input.
// Reduce both to a safe summary before saving it.
/** @param {any} error */
export function failureDetail(error) {
  if (error instanceof SyntaxError) return 'Invalid JSON'
  const message = String(error?.message)
  const command = /^Command failed: (\S+)/.exec(message)
  if (command) return command[1] + ' exited with ' + (error.signal ?? 'status ' + error.status)
  return message.replace(/\s+/g, ' ').slice(0, 300)
}

// The CLI reports the sum of missing file sizes, rounded for humans.
// Do not persist provider output, which may contain credentials or build logs.
/** @param {string} stderr */
export function missingSize(stderr) {
  const progress = /Uploading [^\r\n]*?\([\d.]+[KMGT]?B\/([\d.]+[KMGT]?B)\)/i
  return progress.exec(stderr)?.[1] ?? null
}

/**
 * @param {PreviewPolicy} config
 * @param {string} cwd
 * @param {string} digest
 * @param {Metrics} metrics
 */
function upload(config, cwd, digest, metrics) {
  const { projectId, teamId: orgId, projectName } = config
  writeFileSync(join(cwd, '.vercel', 'project.json'), json({ projectId, orgId, projectName }), { flag: 'wx' })
  /** @type {NodeJS.ProcessEnv} */
  const env = { ...process.env, VERCEL_ORG_ID: orgId, VERCEL_PROJECT_ID: projectId }
  for (const name of Object.keys(env)) if (name.startsWith('GIT_')) delete env[name]
  /** @param {boolean} archive */
  const deploy = archive => spawnSync('vercel', ['deploy', '--prebuilt', '--yes', '--format', 'json',
    ...(archive ? ['--archive=tgz'] : []), '--meta', 'proofDigest=' + digest],
  { cwd, env, encoding: 'utf8', timeout: 420000, maxBuffer: 16 * 1024 * 1024, stdio: ['ignore', 'pipe', 'pipe'] })
  metrics.strategy = 'files'
  let response = deploy(false)
  // Retry only a provider rejection that explicitly requests an archive.
  if (!response.error && response.status === 1 &&
      response.stderr.includes('Try using `--archive=tgz` to limit the amount of files you upload.')) {
    metrics.strategy = 'archive-fallback'
    response = deploy(true)
  }
  if (response.error) throw response.error
  if (response.status !== 0) {
    throw new Error('vercel deploy exited with ' + (response.signal ?? 'status ' + response.status))
  }
  metrics.missingSize = missingSize(response.stderr)
  const result = JSON.parse(response.stdout)
  const deployment = result.deployment ?? result
  if (!/^dpl_[\w-]+$/.test(deployment.id)) throw new Error('Missing deployment ID')
  const remote = JSON.parse(run('vercel', ['api', '/v13/deployments/' + deployment.id, '--scope', orgId], { cwd, env }))
  return checkedDeployment(config, deployment, remote, digest)
}

/**
 * @param {PreviewPolicy} config
 * @param {Omit<Deployment, 'digest'>} deployment
 * @param {any} remote
 * @param {string} digest
 * @returns {Deployment}
 */
export function checkedDeployment(config, deployment, remote, digest) {
  const checks = {
    id: remote.id === deployment.id, team: remote.team?.id === config.teamId,
    project: remote.projectId === config.projectId, digest: remote.meta?.proofDigest === digest,
    url: 'https://' + remote.url === deployment.url, readyState: remote.readyState === 'READY',
    target: remote.target === null
  }
  const failed = Object.entries(checks).filter(([, ok]) => !ok).map(([name]) => name)
  if (failed.length) throw new Error('Unexpected deployment: ' + failed.join(', '))
  return { ...deployment, digest }
}

/**
 * @param {string} branch
 * @param {string} head
 */
function progressPath(branch, head) {
  return join(dirname(paths().settings), 'preview-' + sha256(branch + ':' + head) + '.json')
}

/**
 * @param {PreviewPolicy} config
 * @param {string} base
 * @param {string} branch
 * @param {string} head
 */
async function worker(config, base, branch, head) {
  if (!branch?.startsWith(config.prefix) || !/^[a-f0-9]{40}$/.test(head)) return
  const path = progressPath(branch, head)
  /** @type {Metrics} */
  const metrics = {}
  /** @type {Report} */
  function report(state, reason, detail) {
    const pending = path + '.' + process.pid
    writeFileSync(pending, json({ head, state, reason, detail, ...metrics, updatedAt: Date.now() }))
    renameSync(pending, path)
  }
  let stage = 'eligibility'
  report('checking')
  try {
    const settings = readJson(paths().settings)
    const candidate = builder()
    if (settings.hash !== config.hash ||
        !sameBuilder(config.builders[settings.index], candidate)) {
      return report('deferred', 'reinstall')
    }
    if (git('merge-base', base, head) !== base) return report('deferred', 'outdated_base')
    if (git('diff', '--name-only', '--no-ext-diff', base, head, '--', policyFile, '.github',
      '.proof-ci.json', 'vercel.json', 'vercel.ts')) return report('deferred', 'protected_change')
    /** @param {string} step */
    const progress = step => {
      stage = step
      report(step)
    }
    await publish(config, base, branch, head, settings.index, progress, report, metrics)
  } catch (error) {
    report('deferred', stage + '_failed', failureDetail(error))
  }
}

/**
 * @param {PreviewPolicy} config
 * @param {string} base
 * @param {string} branch
 * @param {string} head
 * @param {number} index
 * @param {(step: string) => void} progress
 * @param {Report} report
 * @param {Metrics} metrics
 */
async function publish(config, base, branch, head, index, progress, report, metrics) {
  progress('waiting_for_pr')
  // Git has no post-push hook. Wait for GitHub to observe this exact revision.
  let pr
  for (let attempt = 0; attempt < 21; attempt++) {
    if (attempt) await sleep(3000)
    pr = findPR(config, branch, head)
    if (pr) break
  }
  if (!pr?.draft || pr.base.sha !== base) return report('deferred', 'no_matching_draft')
  const current = () => {
    const live = findPR(config, branch, head)
    if (!live?.draft || live.number !== pr.number || live.base.sha !== base) return false
    /** @type {Status[]} */
    const statuses = github(config, '/commits/' + head + '/statuses?per_page=100')
    const decision = statuses.find(s => s.context === preview && s.creator?.login === 'github-actions[bot]' &&
        s.description?.includes('#' + pr.number + ' '))
    return !decision || decision.description === 'Waiting #' + pr.number + ' ' + base
  }
  if (!current()) return report('superseded')
  let announced = false
  const root = mkdtempSync(join(tmpdir(), 'proof-ci-preview-'))
  try {
    progress('announce')
    github(config, '/statuses/' + head, announce(config, pr, index, readKey()))
    announced = true
    progress('build')
    const started = Date.now()
    const cwd = join(root, 'deploy')
    const digest = config.builder === 'nextjs'
      ? buildNext(config, root, head, cwd)
      : bundle(build(root, head), cwd)
    metrics.buildMs = Date.now() - started
    if (!current()) return report('superseded')
    progress('upload')
    const uploading = Date.now()
    const deployment = upload(config, cwd, digest, metrics)
    metrics.uploadMs = Date.now() - uploading
    if (!current()) return report('superseded')
    progress('attest')
    github(config, '/statuses/' + head, attest(config, pr, deployment, index, readKey()))
    announced = false
    report('submitted')
  } catch (error) {
    try {
      if (announced && current()) {
        github(config, '/statuses/' + head, announce(config, pr, index, readKey(), undefined, 'deferred'))
      }
    } catch { /* The announcement expires on its own. Report the original failure. */ }
    throw error
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
}

/**
 * @param {string[]} args
 * @param {{ prefix?: string, builder?: string }} values
 * @param {() => string} origin
 */
export async function previewCommand(args, values, origin) {
  const [command, ...rest] = args
  if (command === 'uninstall') return uninstall()
  if (command === 'init') return setup(origin(), values.prefix ?? 'preview/', values.builder)
  const { config, base } = basePolicy()
  if (origin() !== config.repository) throw new Error('Preview repository mismatch')
  if (command === 'install') return install(config)
  if (command === 'enable') return enable(config)
  if (command === 'push') return push(config, rest[0], rest[1])
  if (command === 'worker') return worker(config, base, rest[0], rest[1])
  if (command === 'status') return result(config)
  throw new Error('Unknown preview command')
}
