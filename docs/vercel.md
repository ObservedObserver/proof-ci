# Vercel previews (pilot)

Use this opt-in integration for trusted, same-repository PRs into `main` on GitHub.com. A draft gets an early preview from a local Linux builder. A ready PR gets a Vercel source build. Both paths update a PR comment and the **Proof CI / preview** commit status with a clickable URL. Install this separately from ordinary [test receipts](hooks.md).

## Before enabling it

- Use an established, Git-connected Vercel project with production on `main`, a single project per repo and normal Vercel GitHub deployment reporting. Check that transient branches can trigger preview builds. Keep Preview credentials and data isolated from Production.
- Choose a branch prefix such as `preview/`. Only use it for PRs targeting main. Pushes without a PR on these branches have no automatic deployment. Forks are excluded. Other branches keep native Vercel behavior.
- Reserve `proof-ci-hosted/` for temporary source builds. Make sure branch filters, ignored build steps, deployment protection and other automation permit this path. Projects that depend on the original branch name or SHA for build behavior are incompatible. The hosted commit has an identical tree and different identity. Neither path validates a different merge tree.
- Keep required checks independent. This status comes from GitHub Actions and does not satisfy a required check from the Vercel GitHub App. Never require the artifact transport status. Keep the native integration if it is a required gate.
- Read [Security](../SECURITY.md). Use only a trusted internal repository, reviewed local tooling outside the checkout, POSIX hosts with Docker supporting Linux x64, Git, Node 22+, authenticated GitHub CLI with commit status access and Vercel CLI with access to the linked project. The pilot was tested with Vercel CLI 52.0.0. The builder needs outbound access to npm. Do not enroll agents that process untrusted code.

## Team setup

1. Link the existing project with `vercel link`. Confirm the project, team and project name in `.vercel/project.json`. Keep that directory ignored. From a trusted clone with a GitHub origin, generate the preview policy, standalone coordinator and workflow.

   ```sh
   proof-ci preview init --prefix preview/ --builder static
   ```

   Choose one builder before setup.

   | Builder | Contract |
   | --- | --- |
   | `static` | Node 22, npm lockfile, `npm ci` and `npm run build`. Produces a fresh `dist/index.html` with browser assets only. Limit of 50 MiB and 5,000 files. No hidden files, links, native libraries, custom routes or functions. |
   | `nextjs` | Node 24, npm lockfile, Next.js at repo root with default build command and literal root-relative .vercelignore paths. Builds with Vercel CLI 52.0.0 and `--standalone`. Supports functions, internal output links and routing. No crons. |

   Both use pinned Linux x64 base images. Next.js sets `VERCEL_ENV=preview` without pulling secrets. Avoid projects requiring other Vercel system values, remote build settings, branch-specific variables or custom deployment IDs. Review [prebuilt limitations](https://vercel.com/docs/cli/deploy#when-not-to-use---prebuilt).

2. Review and merge `.proof-ci-preview.json`, `.github/proof-ci/preview.mjs` and `.github/workflows/proof-ci-preview.yml`. Protect them with review. The privileged workflow only checks out main and uses the built-in GitHub token. It needs contents write access to create and clean up temporary refs, deployment read access and PR and status write access. No Vercel credential goes into Actions. Never execute scripts from the PR in this workflow. Read [GitHub's security guidance](https://docs.github.com/en/actions/reference/security/securely-using-pull_request_target).

3. Fetch main. In a pilot branch, run `proof-ci preview enable`. This writes a [Git deployment rule](https://vercel.com/docs/project-configuration/git-configuration) in vercel.json to disable duplicate builds. Review the diff. Existing branch rules and vercel.ts require manual integration. For the default prefix the desired rule is `{"git":{"deploymentEnabled":{"preview/**":false}}}`. Test a PR without a local hook before relying on this route. Verify the hosted preview URL and status on the head, then merge the rule. An ignored build step must allow the temporary branch, even on a docs-only diff.

4. In each trusted clone, run `git fetch origin main` and `proof-ci preview install`. If the builder is unknown, review its public key and exact host environment separately in the preview policy. Merge, fetch and repeat. The hook is shared across linked worktrees. Existing pre-push hooks are left alone. After a policy change, run `proof-ci preview uninstall` and install again.

## Agent workflow

Use a fresh branch such as `preview/menu`. Commit and push normally. Open a draft PR promptly. Future pushes to that draft need no additional commands. The hook starts a detached worker and returns. A worker waits for GitHub to observe the exact pushed revision and an open draft. It archives that commit independently of unstaged files or the next changes the agent starts making.

```sh
proof-ci preview status
```

Read the JSON for the current branch and HEAD. `ok` indicates that the query ran. Wait for `state: "success"` and use `url`. Report `mode` as `local` or `hosted`. Other states include `no_matching_pr`, `waiting`, `pending`, `failure` and `error`. The optional worker record has a phase and an optional reason, such as `protected_change`, `outdated_base`, `build_failed` or `upload_failed`. Failed phases add a `detail`, such as `docker exited with status 1`. It omits command arguments and output, which may contain credentials. A submitted artifact can still be rejected by the coordinator. The status is informational. Recheck the SHA before sharing a URL.

The PR job reads the signed build announcement, leaves the preview status pending and exits. An announcement is valid for four minutes for static output or twelve for Next.js. An absent or expired announcement at kickoff selects a source build. An early valid receipt can complete the preview immediately. A signed failure after announcement requests hosted fallback. The worker checks the live PR before publishing. A ready PR requires a fresh hosted build even when the SHA already has a local preview.

GitHub [status events](https://docs.github.com/en/actions/reference/workflows-and-actions/events-that-trigger-workflows#status) wake short jobs for receipts, failure notices and terminal Vercel statuses on temporary refs. The job checks the latest PR, signed evidence or bot-owned candidate, matching tree and Vercel deployment record. The URL comes from verified evidence. Jobs queue to avoid racing on comments or creating duplicate refs. A green kickoff job only means dispatch succeeded. Check **Proof CI / preview** before sharing a link.

## Transfers and costs

The worker submits the complete validated output with `vercel deploy --prebuilt`. The CLI checks file hashes and uploads missing content. A new project or changed build output can require substantial uploads. Only an explicit provider file limit suggesting an archive triggers a compressed retry. The signer covers the full output digest, including unchanged files. Every push still builds a fresh snapshot.

- `worker.buildMs` measures local build and validation time.
- `worker.uploadMs` includes deployment processing and the provider identity check.
- `worker.strategy` is `files` or `archive-fallback`. `worker.missingSize` is the CLI's rounded missing payload for the successful attempt. A null value means no measurement. Retries and protocol overhead are excluded.

Count both short jobs and any fallback jobs. GitHub [rounds each job separately](https://docs.github.com/en/billing/reference/actions-runner-pricing). The example uses ubuntu-slim. Compare the total with the previous runner class and account for included minutes. [Vercel processing](https://vercel.com/docs/pricing) can still incur charges on prebuilt deployments.

### Next.js build IDs and static assets

Next.js can embed a different build ID in every HTML and React Server Component file on each build. File uploads can then exceed the size of an archive even for a one-byte edit. Measure the first upload and subsequent edits separately. The local Linux builder exposes `PROOF_CI_NEXT_APP_ID`, a hash of the builder image ID, preview policy and committed top-level tree entries excluding the `public/` directory. Projects can opt in with [generateBuildId](https://nextjs.org/docs/app/api-reference/config/next-config-js/generateBuildId) in next.config.ts.

```ts
const appId = process.env.PROOF_CI_NEXT_APP_ID
const nextConfig = {
  ...(process.env.VERCEL_ENV === 'preview' && appId && /^[a-f0-9]{64}$/.test(appId)
    ? { generateBuildId: async () => appId }
    : {}),
}
```

Only use this when public files are independent, served verbatim and never inputs to code generation, imports, asset manifests or server logic. Keep all other build inputs reproducible. Reconsider the setting before adding mutable data, secrets or environment-dependent builds. Leave production and hosted previews on their usual IDs. The ID enables byte reuse. Authorization still depends on a fresh signed receipt for the full commit and validated output. Code or lockfile edits can invalidate most pages.

## Recovery

There is no scheduled poll or automatic wakeup at expiry. If a worker disappears, the GitHub event is lost or the Vercel deployment record arrives late, use Actions → Proof CI previews → Run workflow on main with the PR number. Agents can run the following command with the actual PR number.

```sh
gh workflow run proof-ci-preview.yml --ref main -f pr=42
```

This checks an outstanding source deployment or requests a hosted build for the current head. An unresolved source build older than 15 minutes fails on the next check. Dispatch again to retry after investigating. A new push or marking ready also starts verification. Cancellation can leave an orphaned temporary branch. Check ownership and tip before removing it. For rollback, restore automatic Git deployments and disable the coordinator together. Remove the preview hook with `proof-ci preview uninstall`. The regular commit hook and test policy are independent.

## Upgrade

Replace the installed coordinator and workflow together from the reviewed `src/preview.js` and `examples/vercel-preview.yml`, retaining the configured branch prefix. Merge into main before testing events. Update the external CLI, fetch main, run `proof-ci preview uninstall` and then `proof-ci preview install`. Keep the existing policy and keys.
