import { appendFileSync, readFileSync } from 'node:fs'
import { git, loadContext } from './git.js'
import { checkName } from './policy.js'
import { extract, verifyReceipt } from './receipt.js'
import { verifyTrailer } from './trailer.js'

// Messages can quote the PR body. Drop newlines and the characters that start workflow commands.
/** @param {any} error */
const explain = error => String(error?.message).replace(/[^\w .,:;'"()/=^–-]+/g, ' ').slice(0, 300)

function decide() {
  if (process.env.GITHUB_EVENT_NAME !== 'pull_request') return 'unsupported event'
  const event = JSON.parse(readFileSync(/** @type {string} */ (process.env.GITHUB_EVENT_PATH), 'utf8'))
  const pr = event.pull_request
  const repository = process.env.GITHUB_REPOSITORY
  if (!repository || pr?.base?.repo?.full_name !== repository ||
      pr?.head?.repo?.full_name !== repository) return 'external or missing repository'
  const check = checkName(process.env.INPUT_CHECK)
  process.chdir(process.env.INPUT_DIRECTORY || '.')
  const base = pr.base.sha
  const head = pr.head.sha
  const merge = process.env.GITHUB_SHA
  if (![head, base, merge].every(id => typeof id === 'string' && /^[a-f0-9]{40}$/.test(id))) {
    return 'invalid revision'
  }
  if (git('rev-list', '--parents', '-n', '1', 'HEAD') !== [merge, base, head].join(' ')) {
    return 'checkout does not match the PR merge'
  }
  const context = loadContext(base, head, check)
  if (context.inputs.repository !== repository) return 'repository mismatch'
  if (git('rev-parse', 'HEAD^{tree}') !== context.inputs.tree) return 'merge differs from tested tree'
  try {
    verifyReceipt(extract(pr.body, check), context)
  } catch (error) {
    const reason = 'commit receipt: ' + explain(error)
    if (!context.spec.allowTreeReceipts) return reason
    try {
      verifyTrailer(git('show', '-s', '--no-notes', '--no-show-signature', '--format=%B', head), context)
    } catch (error) {
      return reason + '; tree receipt: ' + explain(error)
    }
  }
  return null
}

let reason
try {
  reason = decide()
} catch (error) {
  reason = explain(error)
}
const skip = reason === null
console.log(skip ? 'Proof CI: verified local result' : 'Proof CI: run CI (' + reason + ')')
appendFileSync(/** @type {string} */ (process.env.GITHUB_OUTPUT), 'skip=' + skip + '\n')
