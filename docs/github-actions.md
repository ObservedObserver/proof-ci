# GitHub Actions integration

## Install from a local checkout

This example works with a project that has a package lock, uses Node 24 and runs `node --test`. Adapt the setup and fallback to your real suite. Keep the check name and command consistent with the base policy.

From the target repository root, set `PROOF_CI_SOURCE` to your reviewed Proof CI checkout. Copy the runtime, including its ESM package metadata.

```sh
mkdir -p .github/actions/proof-ci .github/workflows
cp -R "$PROOF_CI_SOURCE/src" "$PROOF_CI_SOURCE/action.yml" \
  "$PROOF_CI_SOURCE/package.json" "$PROOF_CI_SOURCE/LICENSE" .github/actions/proof-ci/
cp "$PROOF_CI_SOURCE/examples/pull-request.yml" .github/workflows/proof-ci.yml
```

Review [the example workflow](../examples/pull-request.yml), merge the policy and integration using your usual checks, and keep the workflow protected. When adding Proof CI to an existing job, replace its unconditional install and test steps with the guarded steps. Leaving another unconditional copy running will duplicate the work.

The workflow checks out the merge with two parents available, then reads the verifier from a separate checkout of the base SHA. The action gets the PR body from the GitHub event file. It executes no commands from the PR. Its single output, `skip`, is a string. Skip expensive work only if the action succeeded **and** the value is exactly `true`. A failure or missing output must run the ordinary check or block the job.

If the action is hosted in a separate repository, replace the verifier checkout and local action with a reference pinned to a reviewed full commit SHA. Keep the merge checkout at `project` and pass `directory: project`. For a root checkout omit `directory`. Never load verifier code from the PR head.

## Automatic delivery

With [commit signing](hooks.md), the verifier reads a signed trailer from the PR head commit in the merge checkout. This uses the same workflow and requires no PR body change. Keep the vendored runtime in sync when updating the verifier.

## Prepare the PR body for exact-commit checks

Prepare dependencies first. Run from a clean, committed checkout. The following POSIX shell example produces a description without submitting anything. Use a new temporary directory for each PR.

```sh
work=$(mktemp -d)
printf '%s\n' 'Describe the change here.' > "$work/description.md"
proof-ci run unit --base origin/main > "$work/marker.md" &&
  proof-ci body unit --base origin/main < "$work/description.md" > "$work/pr.md"
```

For a new PR, supply the reviewed file as `gh pr create --body-file "$work/pr.md"`. For an existing PR, use its latest body as the input. Review the result before using `gh pr edit NUMBER --body-file "$work/pr.md"`. Do not redirect stdin and stdout to the same path. The command normalizes line endings. Each check gets one marker.

For an existing same-repository PR, you can update its description **before** pushing a newly tested commit. The next synchronize event will include the marker. An earlier event with the old SHA cannot accept the new result. The sample also listens to edits and cancels superseded runs. Editing after a push can start an extra run.

## Enforcement

- Keep the standard `pull_request` event and read-only permissions. Forks and all other events fall back. Keep release and merge queue checks independent.
- Apply branch protection and review to workflows, the verifier, the policy and the test entry points. A PR-controlled workflow can remove its own guard. For a hard boundary use an independently enforced workflow or check provider.
- A check represents one set of interchangeable environments. Use distinct names for platform-specific guarantees such as `unit-linux` and `unit-macos`. An approved Mac receipt for `unit` can skip that check on a Linux runner.
- A receipt is evaluated against the event snapshot. Require an up-to-date branch or a separate merge gate when the base can advance. Re-running an old event can reuse its old policy.
- The job still starts and performs checkout. Measure billed job minutes and elapsed time separately. The GitHub-hosted runner may round a short job up to one minute.

## Troubleshooting

For `skip=false`, confirm the PR is from the same repository, one marker exists for this check, and the base SHA and head SHA match the tested versions. Check the policy, key, clock and approved environment. Ensure the default merge checkout has depth two or more and the merged file tree equals the tested head. A change to the policy, workflows or local actions requires normal CI.

See GitHub's [event reference](https://docs.github.com/en/actions/reference/workflows-and-actions/events-that-trigger-workflows#pull_request), [checkout documentation](https://github.com/actions/checkout), [security guidance](https://docs.github.com/en/actions/reference/security/secure-use) and [runner pricing](https://docs.github.com/en/billing/reference/actions-runner-pricing).
