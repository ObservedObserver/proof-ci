// Installed verbatim as .github/proof-ci/preview.mjs on the trusted default branch.
// Keep this module independent of the application, package manager and PR checkout.
import { createHash, createPublicKey, randomUUID, sign, verify } from 'node:crypto'
import { readFileSync } from 'node:fs'

/**
 * @typedef {import('node:crypto').KeyObject} KeyObject
 * @typedef {{ publicKey: string, platform: string, arch: string, node: string }} Builder
 * @typedef {{ version: 1, repository: string, prefix: string, projectId: string, teamId: string, projectName: string,
 *   builder: 'static' | 'nextjs', image: string, builders: Builder[], hash: string }} PreviewPolicy
 * @typedef {{ ref: string, sha: string, repo: { full_name: string } }} Revision
 * @typedef {{ number: number, state: string, draft: boolean, base: Revision,
 *   head: Omit<Revision, 'repo'> & { repo: Revision['repo'] | null } }} PullRequest
 * @typedef {{ context: string, state: string, description: string | null, target_url: string | null,
 *   created_at: string, creator: { login: string } | null }} Status
 * @typedef {{ id: string, url: string, readyState: string, target: string | null, digest: string }} Deployment
 * @typedef {(path: string, body?: unknown, method?: string) => Promise<any>} GitHub
 * @typedef {() => Promise<boolean>} Current
 */
export const artifact = 'Proof CI / artifact'
export const preview = 'Proof CI / preview'
export const image = 'node@sha256:3f85f6ebae3420802287ac84c5d8f12390b5b594d1348c23940151ea59a2e3e6'
export const nextImage = 'node@sha256:1e2a191da7ef812346099744c3eabe9206ad21fdde53e9c2f5d2eaa76aeb60e0'
export const policyFile = '.proof-ci-preview.json'
const marker = '<!-- proof-ci-preview-v1 -->'
const sha = /^[0-9a-f]{40}$/
const urlPattern = /^https:\/\/[a-z0-9-]+\.vercel\.app$/
const seconds = () => Math.floor(Date.now() / 1000)

/** @param {string} encoded */
function key(encoded) {
  const der = Buffer.from(encoded, 'base64url')
  const result = createPublicKey({ key: der, format: 'der', type: 'spki' })
  if (result.asymmetricKeyType !== 'ed25519' ||
      result.export({ format: 'der', type: 'spki' }).toString('base64url') !== encoded) {
    throw new Error('Expected an Ed25519 preview key')
  }
  return result
}

// Base64url decoding ignores unused trailing bits. Accept only the encoding that signing produces.
/**
 * @param {Buffer} bytes
 * @param {string} encodedKey
 * @param {string} signature
 */
function validSignature(bytes, encodedKey, signature) {
  const decoded = Buffer.from(signature, 'base64url')
  return decoded.toString('base64url') === signature && verify(null, bytes, key(encodedKey), decoded)
}

/**
 * @param {Buffer | string} bytes
 * @returns {PreviewPolicy}
 */
export function policy(bytes) {
  const data = JSON.parse(bytes.toString())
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

/**
 * @param {PreviewPolicy} config
 * @param {PullRequest} pr
 * @param {number} index
 * @param {number} time
 * @param {string} kind
 */
function intent(config, pr, index, time, kind) {
  return Buffer.from(JSON.stringify(['proof-ci.' + kind + '.v1', config.hash, pr.number,
    pr.base.sha, pr.head.ref, pr.head.sha, index, time]))
}

/**
 * @param {PreviewPolicy} config
 * @param {PullRequest} pr
 * @param {number} index
 * @param {KeyObject} privateKey
 */
export function announce(config, pr, index, privateKey, time = seconds(), kind = 'building') {
  const signature = sign(null, intent(config, pr, index, time, kind), privateKey)
  return { context: preview, state: 'pending',
    description: [kind, index, time, signature.toString('base64url')].join('.') }
}

/**
 * @param {PreviewPolicy} config
 * @param {PullRequest} pr
 * @param {Status} status
 */
function signal(config, pr, status) {
  if (status.context !== preview || status.state !== 'pending') return false
  const match = /^(building|deferred)\.(0|[1-9]\d*)\.(\d{10})\.([\w-]{86})$/.exec(status.description ?? '')
  if (!match) return false
  const index = Number(match[2])
  const time = Number(match[3])
  const age = seconds() - time
  return age >= 0 && age < (config.builder === 'nextjs' ? 720 : 240) && !!config.builders[index] &&
    validSignature(intent(config, pr, index, time, match[1]), config.builders[index].publicKey, match[4]) && match[1]
}

/**
 * @param {PreviewPolicy} config
 * @param {PullRequest} pr
 * @param {Deployment} deployment
 * @param {number} index
 * @param {number} time
 */
function message(config, pr, deployment, index, time) {
  const { id, url, readyState, target, digest } = deployment
  if (!/^dpl_[\w-]+$/.test(id) || !urlPattern.test(url) || readyState !== 'READY' ||
      (target !== null && target !== 'preview') || !/^[a-f0-9]{64}$/.test(digest)) {
    throw new Error('Invalid preview deployment')
  }
  return Buffer.from(JSON.stringify(['proof-ci.preview.v1', config.hash, pr.number,
    pr.base.sha, pr.head.ref, pr.head.sha, 'preview', id, url, digest, index, time]))
}

/**
 * @param {PreviewPolicy} config
 * @param {PullRequest} pr
 * @param {Deployment} deployment
 * @param {number} index
 * @param {KeyObject} privateKey
 */
export function attest(config, pr, deployment, index, privateKey, time = seconds()) {
  const signature = sign(null, message(config, pr, deployment, index, time), privateKey)
  return { context: artifact, state: 'success',
    target_url: deployment.url + '/#proof-ci=' + deployment.id + '.' + deployment.digest,
    description: ['v1', index, time, signature.toString('base64url')].join('.') }
}

/**
 * @param {PreviewPolicy} config
 * @param {PullRequest} pr
 * @param {Status} status
 */
export function verifyArtifact(config, pr, status, now = seconds()) {
  const match = /^v1\.(0|[1-9]\d*)\.(\d{10})\.([\w-]{86})$/.exec(status.description ?? '')
  const link = /^(https:\/\/[a-z0-9-]+\.vercel\.app)\/#proof-ci=(dpl_[\w-]+)\.([a-f0-9]{64})$/.exec(status.target_url ?? '')
  if (status.context !== artifact || status.state !== 'success') throw new Error('Expected a successful artifact status')
  if (!match) throw new Error('Malformed artifact receipt')
  if (!link) throw new Error('Malformed artifact link')
  const [, url, id, digest] = link
  const index = Number(match[1])
  const time = Number(match[2])
  const bytes = message(config, pr, { id, url, digest, readyState: 'READY', target: null }, index, time)
  if (!config.builders[index]) throw new Error('Unknown artifact builder')
  if (time > now || now - time >= 600) throw new Error('Stale or future artifact receipt')
  if (!validSignature(bytes, config.builders[index].publicKey, match[3])) throw new Error('Invalid artifact signature')
  return url
}

/**
 * @param {PreviewPolicy} config
 * @param {PullRequest | undefined} pr
 * @returns {pr is PullRequest}
 */
export function eligible(config, pr) {
  return !!pr && pr.state === 'open' && Number.isSafeInteger(pr.number) &&
    pr.base.repo.full_name === config.repository && pr.head.repo?.full_name === config.repository &&
    pr.base.ref === 'main' && pr.head.ref.startsWith(config.prefix) &&
    sha.test(pr.base.sha) && sha.test(pr.head.sha) && typeof pr.draft === 'boolean'
}

/**
 * @param {string} url
 * @param {string | undefined} token
 * @param {unknown} body
 */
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

/**
 * @param {GitHub} github
 * @param {PullRequest} pr
 * @param {string} text
 * @param {Current} current
 */
async function comment(github, pr, text, current) {
  const path = '/issues/' + pr.number + '/comments'
  /** @type {{ id: number, body: string, user: { login: string } }[]} */
  const comments = await github(path + '?per_page=100')
  const previous = comments.find(c => c.user.login === 'github-actions[bot]' && c.body.startsWith(marker))
  if (!await current()) return
  const body = marker + '\n**Proof CI Preview** · `' + pr.head.sha.slice(0, 10) + '` · ' + text
  if (previous) await github('/issues/comments/' + previous.id, { body }, 'PATCH')
  else await github(path, { body })
}

/** @param {Status} s */
const bot = s => s.creator?.login === 'github-actions[bot]' && s.context === preview
/** @param {string} head */
const statuses = head => '/commits/' + head + '/statuses?per_page=100'
const candidateMessage = /^ci: build (proof-ci-hosted\/(\d+)-[0-9a-f-]{36}) from ([a-f0-9]{40})$/
const pending = /^Source #(\d+) (draft|ready) ([a-f0-9]{40}) ([a-f0-9]{40})$/

// A fresh same-tree commit prevents Git integration deduplication. Record the
// candidate before creating the ref so even an immediate callback can resume.
/**
 * @param {PullRequest} pr
 * @param {GitHub} github
 * @param {Current} current
 * @param {(state: string, description: string, url?: string) => Promise<unknown>} publish
 */
async function startSource(pr, github, current, publish) {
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
  if (!await current()) return { state: 'superseded' }
  await publish('pending', ['Source', '#' + pr.number, pr.draft ? 'draft' : 'ready', pr.base.sha, candidate.sha].join(' '))
  await github('/git/refs', { ref: 'refs/heads/' + branch, sha: candidate.sha })
  return { state: 'pending', mode: 'Hosted', candidate: candidate.sha }
}

/**
 * @param {PreviewPolicy} config
 * @param {GitHub} github
 * @param {string} candidate
 * @param {string} created
 * @param {PullRequest} pr
 * @returns {Promise<string | undefined>}
 */
async function sourceResult(config, github, candidate, created, pr) {
  const commit = await github('/git/commits/' + candidate)
  const head = await github('/git/commits/' + pr.head.sha)
  const match = candidateMessage.exec(commit.message)
  if (!match || Number(match[2]) !== pr.number || match[3] !== pr.head.sha ||
      commit.sha !== candidate || commit.tree.sha !== head.tree.sha ||
      commit.parents.length !== 1 || commit.parents[0].sha !== pr.head.sha) {
    throw new Error('Wrong acceptance commit')
  }
  const deployments = await github('/deployments?sha=' + candidate + '&environment=Preview')
  for (const d of deployments) {
    if (d.sha !== candidate || d.creator?.login !== 'vercel[bot]' || d.environment !== 'Preview') continue
    const [status] = await github('/deployments/' + d.id + '/statuses')
    if (status?.creator?.login !== 'vercel[bot]' || status.state !== 'success') continue
    const url = status.environment_url
    if (urlPattern.test(url) && url.startsWith('https://' + config.projectName + '-')) return url
  }
  /** @type {Status[]} */
  const reports = await github(statuses(candidate))
  const status = reports.find(s => s.creator?.login === 'vercel[bot]' && s.context === 'Vercel')
  if (status?.state === 'error' || status?.state === 'failure') throw new Error('Vercel source build failed')
  if (Date.now() - Date.parse(created) >= 900000) throw new Error('No matching Vercel Preview deployment')
}

/**
 * @param {GitHub} github
 * @param {string} candidate
 * @param {number} number
 * @param {string} head
 */
async function removeCandidate(github, candidate, number, head) {
  const commit = await github('/git/commits/' + candidate)
  const match = candidateMessage.exec(commit.message)
  if (!match || Number(match[2]) !== number || match[3] !== head || commit.sha !== candidate ||
      commit.parents.length !== 1 || commit.parents[0].sha !== head) return
  const ref = 'heads/' + match[1]
  /** @type {{ ref: string, object: { sha: string } }[]} */
  const refs = await github('/git/matching-refs/' + ref)
  if (refs.some(r => r.ref === 'refs/' + ref && r.object.sha === candidate)) {
    await github('/git/refs/' + ref, undefined, 'DELETE')
  }
}

/**
 * @param {PreviewPolicy} config
 * @param {PullRequest} pr
 * @param {{ github: GitHub }} api
 */
export async function coordinate(config, pr, { github }, trigger = 'opened') {
  if (!eligible(config, pr)) return { state: 'ignored' }
  const current = async () => {
    const live = await github('/pulls/' + pr.number)
    return eligible(config, live) && live.head.sha === pr.head.sha && live.base.sha === pr.base.sha &&
      live.head.ref === pr.head.ref && live.draft === pr.draft
  }
  /** @type {(state: string, description: string, url?: string) => Promise<unknown>} */
  const publish = (state, description, url) => github('/statuses/' + pr.head.sha,
    { context: preview, state, description, target_url: url })
  const stale = { state: 'superseded' }
  if (!await current()) return stale
  /** @type {Status[]} */
  let records = await github(statuses(pr.head.sha))
  const previous = records.find(s => bot(s) && s.description?.includes('#' + pr.number + ' '))
  const match = previous?.state === 'pending' && pending.exec(previous.description ?? '')
  const resume = match && match[2] === (pr.draft ? 'draft' : 'ready') && match[3] === pr.base.sha
  const scope = '#' + pr.number + ' ' + pr.base.sha
  const waiting = previous?.description === 'Waiting ' + scope && previous.state === 'pending'
  const manual = trigger === 'workflow_dispatch'
  if (trigger === 'status' && previous?.state !== 'pending') return { state: 'ignored' }
  if (!manual && previous?.state === 'success' && previous.description?.endsWith(scope) &&
      (pr.draft || previous.description.startsWith('Hosted preview ')) &&
      !['reopened', 'ready_for_review', 'converted_to_draft'].includes(trigger)) return { state: 'ignored' }

  if (match && !resume) await removeCandidate(github, match[4], pr.number, pr.head.sha)
  let cleanup
  try {
    let url
    if (resume) {
      const candidate = match[4]
      cleanup = () => removeCandidate(github, candidate, pr.number, pr.head.sha)
      url = await sourceResult(config, github, candidate, previous.created_at, pr)
      if (!url) {
        cleanup = undefined
        return { state: 'pending', mode: 'Hosted', candidate }
      }
    } else {
      if (!waiting) {
        await publish('pending', 'Waiting ' + scope)
        await comment(github, pr, 'Building…', current)
        records = await github(statuses(pr.head.sha))
      }
      if (pr.draft && !manual) {
        for (const record of records) {
          if (record.context !== artifact) continue
          try {
            url = verifyArtifact(config, pr, record)
            break
          } catch (/** @type {any} */ error) {
            console.error('Proof CI Preview: ignoring artifact (' + error.message + ')')
          }
        }
        if (!url && records.map(s => signal(config, pr, s)).find(Boolean) === 'building') {
          return { state: 'pending', mode: 'Local' }
        }
      }
      if (!url) return await startSource(pr, github, current, publish)
    }
    const mode = resume ? 'Hosted' : 'Local'
    if (!await current()) return stale
    await comment(github, pr, '[' + mode + ' preview](' + url + ')', current)
    if (!await current()) return stale
    await publish('success', mode + ' preview ' + scope, url)
    return { state: 'success', mode, url }
  } catch (error) {
    if (await current()) {
      await publish('failure', 'Preview failed ' + scope)
      await comment(github, pr, 'Preview failed. See Actions logs.', current)
    }
    throw error
  } finally {
    if (cleanup) await cleanup()
  }
}

// A webhook only wakes the coordinator. Re-read the live PR and the bot's
// status on its head. Never publish a URL or delete a ref from event data.
/**
 * @param {PreviewPolicy} config
 * @param {string | undefined} name
 * @param {any} event
 * @param {{ github: GitHub }} api
 */
export async function handle(config, name, event, api) {
  const { github } = api
  if (name === 'pull_request_target') {
    return coordinate(config, event.pull_request, api, event.action)
  }
  if (name === 'workflow_dispatch' && /^[1-9]\d*$/.test(event.inputs?.pr)) {
    return coordinate(config, await github('/pulls/' + event.inputs.pr), api, name)
  }
  if (name !== 'status' || !sha.test(event.sha)) throw new Error('Unexpected preview event')
  if (event.context === 'Vercel') {
    const commit = await github('/git/commits/' + event.sha)
    const match = candidateMessage.exec(commit.message)
    if (!match) return { state: 'ignored' }
    const [, , number, head] = match
    /** @type {PullRequest} */
    const pr = await github('/pulls/' + number)
    /** @type {Status[]} */
    const records = await github(statuses(head))
    const owner = records.find(s => {
      const source = pending.exec(s.description ?? '')
      return bot(s) && s.state === 'pending' && source?.[4] === event.sha && source?.[1] === number
    })
    if (!owner) return { state: 'ignored' }
    if (!eligible(config, pr) || pr.head.sha !== head || records.find(s => bot(s) && s.description?.includes('#' + number + ' ')) !== owner) {
      await removeCandidate(github, event.sha, pr.number, head)
      return { state: 'superseded' }
    }
    return coordinate(config, pr, api, name)
  }
  /** @type {PullRequest[]} */
  const pulls = await github('/commits/' + event.sha + '/pulls?per_page=100')
  const results = []
  for (const pr of pulls) {
    if (eligible(config, pr) && pr.head.sha === event.sha) results.push(await coordinate(config, pr, api, name))
  }
  return results
}

export async function run() {
  const config = policy(readFileSync(policyFile))
  const { GITHUB_EVENT_NAME, GITHUB_REPOSITORY, GITHUB_EVENT_PATH, GITHUB_TOKEN } = process.env
  if (GITHUB_REPOSITORY !== config.repository) throw new Error('Unexpected repository')
  const result = await handle(config, GITHUB_EVENT_NAME, JSON.parse(readFileSync(/** @type {string} */ (GITHUB_EVENT_PATH), 'utf8')), {
    github: (path, body, method) => request('https://api.github.com/repos/' + config.repository + path,
      GITHUB_TOKEN, body, method)
  })
  console.log(JSON.stringify(result))
}
