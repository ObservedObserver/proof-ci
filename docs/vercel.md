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

Read the JSON for the current branch and HEAD. `ok` indicates that the query ran. Wait for `state: "success"` and use `url`. Report `mode` as `local` or `hosted`. Other states include `no_matching_pr`, `waiting`, `pending`, `failure` and `error`. The optional worker record has a phase and an optional reason, such as `protected_change`, `outdated_base`, `build_failed` or `upload_failed`. A submitted artifact can still be rejected by the coordinator. The status is informational. Recheck the SHA before sharing a URL.

A draft waits about 20 seconds for evidence. A signed build announcement extends this to about four minutes for static or twelve for Next.js. Missing, invalid or stale evidence selects hosted execution. A ready PR always requests a fresh hosted tree on opening, readiness or a new update. The coordinator checks for a live matching PR and a successful Vercel bot Preview deployment before reporting the result. Superseded work can still incur compute charges. Budget for the Actions runner while it waits and for Vercel deployment processing.

## Recovery

A failed deployment or missing native Vercel report fails the preview status. Inspect the Actions log and Vercel deployment, then rerun the workflow for the current head. Cancellation can leave a pending status or an orphaned temporary branch. Check the run and tip before removing a leftover ref. For rollback, restore automatic Git deployments and disable the coordinator together. Remove the preview hook with `proof-ci preview uninstall`. The regular commit hook and test policy are independent.
