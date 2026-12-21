// Installed verbatim as .github/proof-ci/preview.mjs on the trusted default branch.
// Keep this module independent of the application, package manager and PR checkout.
import { createHash, createPublicKey, randomUUID, sign, verify } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { setTimeout as sleep } from 'node:timers/promises'

export const artifact = 'Proof CI / artifact'
export const preview = 'Proof CI / preview'
export const image = 'node@sha256:3f85f6ebae3420802287ac84c5d8f12390b5b594d1348c23940151ea59a2e3e6'
export const nextImage = 'node@sha256:1e2a191da7ef812346099744c3eabe9206ad21fdde53e9c2f5d2eaa76aeb60e0'
export const policyFile = '.proof-ci-preview.json'
const marker = '<!-- proof-ci-preview-v1 -->'
const sha = /^[0-9a-f]{40}$/
const urlPattern = /^https:\/\/[a-z0-9-]+\.vercel\.app$/
const seconds = () => Math.floor(Date.now() / 1000)

function key(encoded) {
  const der = Buffer.from(encoded, 'base64url')
  const result = createPublicKey({ key: der, format: 'der', type: 'spki' })
  if (result.asymmetricKeyType !== 'ed25519' ||
      result.export({ format: 'der', type: 'spki' }).toString('base64url') !== encoded) {
    throw new Error('Expected an Ed25519 preview key')
  }
  return result
}

export function policy(bytes) {
  const data = JSON.parse(bytes)
  const { version, repository, prefix, projectId, teamId, projectName, builders } = data
  if (version !== 1 || Object.keys(data).length !== 9 ||
      data.prefix === 'proof-ci-hosted/' || !['static', 'nextjs'].includes(data.builder) || data.image !== (data.builder === 'static' ? image : nextImage) ||
      ![repository, prefix, projectId, teamId].every(v => typeof v === 'string') ||
      !/^[\w-]+\/[\w.-]+$/.test(repository) || !/^[a-zA-Z0-9_-]+\/$/.test(prefix) ||
      !/^prj_[\w-]+$/.test(projectId) || !/^team_[\w-]+$/.test(teamId) ||
      typeof projectName !== 'string' || !/^[a-z0-9][a-z0-9._-]*$/.test(projectName) ||
      !Array.isArray(builders) || !builders.length) throw new Error('Invalid preview policy')
  for (const builder of builders) {
    key(builder.publicKey)
    if (Object.keys(builder).length !== 4 || ![builder.platform, builder.arch, builder.node]
      .every(v => typeof v === 'string' && v.length)) throw new Error('Invalid builder')
  }
  return { ...data, hash: createHash('sha256').update(bytes).digest('hex') }
}

function intent(config, pr, index, time) {
  return Buffer.from(JSON.stringify(['proof-ci.building.v1', config.hash, pr.number,
    pr.base.sha, pr.head.ref, pr.head.sha, index, time]))
}

export function announce(config, pr, index, privateKey, time = seconds()) {
  const signature = sign(null, intent(config, pr, index, time), privateKey)
  return { context: preview, state: 'pending',
    description: ['building', index, time, signature.toString('base64url')].join('.') }
}

function building(config, pr, status) {
  if (status.context !== preview || status.state !== 'pending') return false
  const match = /^building\.(\d+)\.(\d{10})\.([\w-]{86})$/.exec(status.description)
  if (!match) return false
  const index = Number(match[1])
  const time = Number(match[2])
  const age = seconds() - time
  return age >= 0 && age < 240 && !!config.builders[index] && verify(null,
    intent(config, pr, index, time), key(config.builders[index].publicKey), Buffer.from(match[3], 'base64url'))
}

function message(config, pr, deployment, index, time) {
  const { id, url, readyState, target, digest } = deployment
  if (!/^dpl_[\w-]+$/.test(id) || !urlPattern.test(url) || readyState !== 'READY' ||
      ![null, 'preview'].includes(target) || !/^[a-f0-9]{64}$/.test(digest)) {
    throw new Error('Invalid preview deployment')
  }
  return Buffer.from(JSON.stringify(['proof-ci.preview.v1', config.hash, pr.number,
    pr.base.sha, pr.head.ref, pr.head.sha, 'preview', id, url, digest, index, time]))
}

export function attest(config, pr, deployment, index, privateKey, time = seconds()) {
  const signature = sign(null, message(config, pr, deployment, index, time), privateKey)
  return { context: artifact, state: 'success',
    target_url: deployment.url + '/#proof-ci=' + deployment.id + '.' + deployment.digest,
    description: ['v1', index, time, signature.toString('base64url')].join('.') }
}

export function verifyArtifact(config, pr, status, now = seconds()) {
  const match = /^v1\.(\d+)\.(\d{10})\.([\w-]{86})$/.exec(status.description)
  const link = /^(https:\/\/[a-z0-9-]+\.vercel\.app)\/#proof-ci=(dpl_[\w-]+)\.([a-f0-9]{64})$/.exec(status.target_url)
  if (!match || !link || status.context !== artifact || status.state !== 'success') {
    throw new Error('Unexpected deployment')
  }
  const [, url, id, digest] = link
  const index = Number(match[1])
  const time = Number(match[2])
  const bytes = message(config, pr, { id, url, digest, readyState: 'READY', target: null }, index, time)
  if (time > now || now - time >= 600 ||
      !verify(null, bytes, key(config.builders[index].publicKey), Buffer.from(match[3], 'base64url'))) {
    throw new Error('Invalid or expired artifact receipt')
  }
  return url
}

export function eligible(config, pr) {
  return pr?.state === 'open' && Number.isSafeInteger(pr.number) &&
    pr.base.repo.full_name === config.repository && pr.head.repo?.full_name === config.repository &&
    pr.base.ref === 'main' && pr.head.ref.startsWith(config.prefix) &&
    sha.test(pr.base.sha) && sha.test(pr.head.sha) && typeof pr.draft === 'boolean'
}

async function request(url, token, body, method = body ? 'POST' : 'GET') {
  if (!token) throw new Error('Missing API token')
  const response = await fetch(url, {
    method, redirect: 'error', signal: AbortSignal.timeout(15000),
    headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
    body: JSON.stringify(body)
  })
  if (!response.ok) throw new Error(new URL(url).hostname + ' returned HTTP ' + response.status)
  if (response.status !== 204) return response.json()
}

async function waitForArtifact(config, pr, { github, pause }, current) {
  // Give a worker time to see the PR. Extend the window only for an enrolled builder.
  let attempts = 5
  for (let attempt = 0; attempt < attempts; attempt++) {
    if (attempt) await pause(5000)
    if (!await current()) return
    const statuses = await github('/commits/' + pr.head.sha + '/statuses?per_page=100')
    const status = statuses.find(item => item.context === artifact)
    if (!status) {
      if (statuses.some(item => building(config, pr, item))) attempts = config.builder === 'nextjs' ? 145 : 49
      continue
    }
    try {
      return verifyArtifact(config, pr, status)
    } catch {
      return
    }
  }
}

// A second ref at the same SHA can be deduplicated. Use a fresh empty commit
// whose tree exactly matches the PR head and leave the contributor's branch alone.
async function buildSource(config, pr, { github, pause }, current) {
  const head = await github('/git/commits/' + pr.head.sha)
  if (head.sha !== pr.head.sha || !sha.test(head.tree.sha)) throw new Error('Wrong PR commit')
  const branch = 'proof-ci-hosted/' + pr.number + '-' + randomUUID()
  const candidate = await github('/git/commits', {
    tree: head.tree.sha, parents: [head.sha], message: 'ci: build ' + branch + ' from ' + head.sha
  })
  if (!sha.test(candidate.sha) || candidate.tree.sha !== head.tree.sha ||
      candidate.parents.length !== 1 || candidate.parents[0].sha !== head.sha) {
    throw new Error('Wrong acceptance commit')
  }
  if (!await current()) return
  const ref = 'heads/' + branch
  await github('/git/refs', { ref: 'refs/' + ref, sha: candidate.sha })
  try {
    for (let attempt = 0; attempt < 90; attempt++) {
      await pause(10000)
      if (attempt % 3 === 0 && !await current()) return
      const deployments = await github('/deployments?sha=' + candidate.sha + '&environment=Preview')
      for (const d of deployments) {
        if (d.sha !== candidate.sha || d.creator?.login !== 'vercel[bot]' || d.environment !== 'Preview') continue
        const [status] = await github('/deployments/' + d.id + '/statuses')
        if (status?.creator?.login !== 'vercel[bot]' || status.state !== 'success') continue
        const url = status.environment_url
        if (urlPattern.test(url) && url.startsWith('https://' + config.projectName + '-')) return url
      }
      if (attempt % 3 === 0) {
        const statuses = await github('/commits/' + candidate.sha + '/statuses')
        const status = statuses.find(s => s.creator?.login === 'vercel[bot]' && s.context === 'Vercel')
        if (['error', 'failure'].includes(status?.state)) throw new Error('Vercel source build failed')
      }
    }
    throw new Error('No matching Vercel Preview deployment')
  } finally {
    const live = await github('/git/ref/' + ref)
    if (live.object.sha === candidate.sha) await github('/git/refs/' + ref, undefined, 'DELETE')
  }
}

async function comment(github, pr, text, current) {
  const path = '/issues/' + pr.number + '/comments'
  const comments = await github(path + '?per_page=100')
  const previous = comments.find(c => c.user.login === 'github-actions[bot]' && c.body.startsWith(marker))
  if (!await current()) return
  const body = marker + '\n**Proof CI Preview** · `' + pr.head.sha.slice(0, 10) + '` · ' + text
  if (previous) await github('/issues/comments/' + previous.id, { body }, 'PATCH')
  else await github(path, { body })
}

export async function coordinate(config, pr, api) {
  if (!eligible(config, pr)) return { state: 'ignored' }
  const { github } = api
  const current = async () => {
    const live = await github('/pulls/' + pr.number)
    return eligible(config, live) && live.head.sha === pr.head.sha && live.base.sha === pr.base.sha &&
      live.head.ref === pr.head.ref && live.draft === pr.draft
  }
  const context = preview
  const publish = (state, description, url) => github('/statuses/' + pr.head.sha,
    { context, state, description, target_url: url })
  const stale = { state: 'superseded' }
  if (!await current()) return stale
  await publish('pending', pr.draft ? 'Waiting for preview' : 'Building from source')
  try {
    await comment(github, pr, 'Building…', current)
    let url = pr.draft && await waitForArtifact(config, pr, api, current)
    const mode = url ? 'Local' : 'Hosted'
    if (!url) {
      if (!await current()) return stale
      url = await buildSource(config, pr, api, current)
    }
    if (!url || !await current()) return stale
    await comment(github, pr, '[' + mode + ' preview](' + url + ')', current)
    if (!await current()) return stale
    await publish('success', mode + ' preview', url)
    return { state: 'success', mode, url }
  } catch (error) {
    if (await current()) {
      await publish('failure', 'Preview failed. See Actions logs.')
      await comment(github, pr, 'Preview failed. See Actions logs.', current)
    }
    throw error
  }
}

export async function run() {
  const config = policy(readFileSync(policyFile))
  const { GITHUB_EVENT_NAME, GITHUB_REPOSITORY, GITHUB_EVENT_PATH, GITHUB_TOKEN } = process.env
  if (GITHUB_EVENT_NAME !== 'pull_request_target' || GITHUB_REPOSITORY !== config.repository) {
    throw new Error('Unexpected workflow or repository')
  }
  const pr = JSON.parse(readFileSync(GITHUB_EVENT_PATH)).pull_request
  const result = await coordinate(config, pr, {
    pause: sleep,
    github: (path, body, method) => request('https://api.github.com/repos/' + config.repository + path,
      GITHUB_TOKEN, body, method)
  })
  console.log(JSON.stringify(result))
}
