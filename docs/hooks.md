# Automatic signing at commit time

The Git `commit-msg` hook works with developers, editors and agents that use normal Git commits. A successful check adds one short signed trailer per check to the commit. Git transports the receipt with the code. Opening a PR on the web, through an API or with `gh pr create` needs no extra step. A new signed head replaces the effective result automatically. Proof CI never edits the PR or contacts GitHub.

## Team setup

1. Review the [trust model](../SECURITY.md). Choose deterministic checks that depend on the file tree. A trailer can be copied between commits with the same tested tree and base. Its signature and timestamp remain in Git history.
2. Install the [workflow](github-actions.md) with an up-to-date verifier, including `src/trailer.js`. Use `proof-ci init OWNER/REPO --tree` for a new policy. For an existing policy, add `"allowTreeReceipts": true` inside each eligible check. Leave it off for checks that need exact commit identity.
3. Merge the policy and workflow with ordinary CI. Each developer runs `proof-ci install`. If the key or environment needs review, share the printed enrollment details with a maintainer. After approval and merge, fetch the base and repeat installation. Each authorized key can attest to any approved environment for that check.

## One-time setup per clone

Proof CI maintainers can run `npm run setup` from a trusted checkout of Proof CI itself. The hook uses a snapshot of the CLI from the local `origin/main`, so working-tree edits cannot change its implementation. Refresh with `git fetch origin main` and rerun setup after a CLI or policy update. Use `npm run setup -- --manual` for a custom hook manager.

For other repositories, use a reviewed installation outside the target checkout. From a trusted Proof CI source release, use `npm pack` and install the generated tarball globally. In the target repository, run:

```sh
git fetch origin main
proof-ci install
```

This selects `unit` and `origin/main`. To choose multiple checks or a different target, run `proof-ci install unit lint --base origin/develop`. Installation reads the tracked base policy, validates key and environment, and pins the policy digest. It does not test or change tracked files. Repeat after reviewing a policy change or moving the CLI or Node installation. Keep the configured base current using your normal fetch and update workflow.

Git now starts the checks automatically after you finish editing a commit message. Stage changes, commit, push and create a PR normally. No push hook, API credentials or additional branch is required. To inspect a trailer, use `git log -1 --format=%B`.

## Behavior

- The hook sees Git's active index, including an alternate index used by some commit modes. It checks the worktree against that tree before and after testing. It never stages or stashes files. Prepare dependencies as usual.
- If the configured Node executable or CLI has been moved or removed, for example by a version manager after an upgrade, the managed hook prints a notice and lets the commit through without a receipt. Rerun the installation to resume signing. Amending in this state keeps any old trailer in the message. Verification still rejects it if the tree or another signed input changed. Hooks installed by earlier versions block the commit instead until reinstalled.
- Merge commits with an active `MERGE_HEAD` defer to CI without running local commands. The hook cannot establish the origin of other changes. Keep untrusted code in a separate clone.
- Unstaged edits, untracked non-ignored files, a missing approved key, a moved base outside your branch history, a changed policy or a protected path change defer to ordinary CI. The hook removes stale managed markers on amend. A command that actually fails or changes tracked inputs stops the commit.
- Each selected check has one cache entry per worktree. Rewording a commit can reuse a fresh signature when the base, tree, key, environment and policy match. A changed tree runs the checks again. Tests that depend on ignored files or services need independent controls.
- Only the current PR head's message counts. The action still checks the base, merge parents and merge tree. If the remote base moved, a hook was not run, a receipt expired, or a host strips trailers, normal CI runs. No history rewrite is required.
- Linked worktrees share hook configuration and use independent caches. Install only in clones where every worktree runs trusted code. The hook uses the configured Node executable. If using `PROOF_CI_KEY`, set it in the environment of the process that invokes Git.
- Run `proof-ci uninstall` (or `node bin/proof-ci.js uninstall` here) to remove the managed hook and settings. This leaves keys, cached runtimes, receipts and existing commit messages untouched.

## Existing hooks

The installer refuses to overwrite another hook or write into a custom hooks directory. With an existing hook manager, use `proof-ci install --manual` and add the following invocation to its `commit-msg` stage. Make sure a nonzero result aborts the commit.

```sh
proof-ci hook "$1" || exit $?
```

With manual installation, remove that invocation when uninstalling. Never add a mandatory call to a shared hook without arranging enrollment for every contributor.

See the Git documentation for [commit-msg](https://git-scm.com/docs/githooks#_commit_msg), [writing an index tree](https://git-scm.com/docs/git-write-tree) and [trailers](https://git-scm.com/docs/git-interpret-trailers).
