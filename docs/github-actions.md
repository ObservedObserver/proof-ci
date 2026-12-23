# GitHub Actions integration

## Generate a workflow

Run this in a new target project with the Proof CI CLI installed.

```sh
proof-ci init --tree --workflow
```

The CLI recognizes GitHub HTTPS and SSH origin URLs. For any other URL, supply the exact name with `proof-ci init OWNER/REPOSITORY --tree --workflow`. The command writes `.proof-ci.json` and `.github/workflows/proof-ci.yml` without replacing existing files. It never stages or publishes a change. For an existing policy, copy [the example](../examples/pull-request.yml) or adapt the steps below.

The example assumes Node 24, an npm lockfile and `node --test`. Review the fallback and local policy together. Merge the integration with ordinary CI, then [install the hook](hooks.md).

## Integrate with an existing job

Keep a depth-two merge checkout. Insert the pinned verifier before expensive work, then guard each install, build and test step for the same check.

```yaml
- uses: actions/checkout@d23441a48e516b6c34aea4fa41551a30e30af803
  with:
    fetch-depth: 2
    persist-credentials: false
- uses: ObservedObserver/proof-ci@5d5ae2c66ac7bf93dcaf880f9ff4126c35b34134 # verifier in 0.3.0
  id: proof
  continue-on-error: true
  with:
    check: unit
- name: Run unit tests
  if: steps.proof.outcome != 'success' || steps.proof.outputs.skip != 'true'
  run: node --test
```

The verifier reads the PR body from the event file, the head message from Git and the policy from the base commit. It executes no PR commands. It returns one string output, `skip`. Only a successful action with value `true` can replace the check. Missing outputs and errors must run the fallback or block the job.

For a matrix, [Proof CI's own workflow](https://github.com/ObservedObserver/proof-ci/blob/main/.github/workflows/test.yml) shows how to verify once before dispatching jobs. It loads the verifier from a separate checkout of the base SHA to exercise the current trusted implementation. An external pinned action needs only the merge checkout. Never load the verifier from the PR head.

## Automatic delivery

With [commit signing](hooks.md), the verifier reads a signed trailer from the PR head commit in the merge checkout. This uses the same workflow and requires no PR body change. Review and update the pinned revision when upgrading.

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

For `skip=false`, the verifier's log line gives the reason in parentheses. When both receipt types are allowed, it lists why each was rejected. Then confirm the PR is from the same repository, one marker exists for this check, and the base SHA and head SHA match the tested versions. Check the policy, key, clock and approved environment. Ensure the default merge checkout has depth two or more and the merged file tree equals the tested head. A change to the policy, workflows or local actions requires normal CI.

See GitHub's [event reference](https://docs.github.com/en/actions/reference/workflows-and-actions/events-that-trigger-workflows#pull_request), [checkout documentation](https://github.com/actions/checkout), [security guidance](https://docs.github.com/en/actions/reference/security/secure-use) and [runner pricing](https://docs.github.com/en/billing/reference/actions-runner-pricing).
