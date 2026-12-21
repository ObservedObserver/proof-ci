# Agent integration

A coding agent that uses Git's normal commit flow inherits the [installed hook](hooks.md). No agent-specific plugin, GitHub write token or post-push process is required. Run in a trusted clone with the enrolled developer environment. Give each concurrent agent a separate worktree.

## Default workflow

Stage the intended changes, commit, push and open the PR as usual. The hook runs the configured checks, signs the staged tree and appends the receipts. No agent needs to copy a signature or patch a PR description. A commit created by a service or library that skips Git hooks will use regular CI unless other valid evidence exists.

For the separate [Vercel pilot](vercel.md), push an enrolled branch and open a draft PR. Use `proof-ci preview status` for the current head, worker progress, deployment mode and URL. A completed Actions kickoff can still mean the preview is pending. Wait for a hosted preview after marking ready. If a builder disappears, dispatch the [recovery workflow](vercel.md#recovery) for the PR. Keep native test receipts and deployment status separate.

## Earlier feedback

Use `proof-ci prepare` in place of a redundant final test run when the change is staged. The hook verifies and reuses matching cached results. Changes to the inputs trigger new tests. Neither agent command stages files, creates commits, updates a remote or modifies a PR. The configured test commands can have their own side effects.

| Command | Standard output | Exit status |
| --- | --- | --- |
| `proof-ci prepare` | JSON with `ok`, the local `base`, current `head`, staged `tree` and a list of check names with `reused` flags | 0 when all selected checks have valid receipts |
| `proof-ci status` | JSON with `ok`, `base`, `head` and each check's `valid` flag plus Unix `expiresAt` or `reason` | 0 when the current HEAD has valid trailers for all selected checks |

A failed command returns a nonzero exit status. Setup and test failures produce `{"ok":false,"error":"..."}` on stdout. Test logs go to stderr. Status only inspects HEAD against the locally configured base. It cannot confirm that a remote PR is eligible, that the base is current or that the merge tree matches. GitHub Actions makes the final decision.

## Optional repository instructions

For agents that read project instructions, the following text can be included in the team's existing guidance.

> In a trusted clone with Proof CI configured, stage only the intended files. Run `proof-ci prepare` for early feedback or let the normal Git commit hook run the same checks. Fix test failures. Leave unrelated files alone. After committing, use `proof-ci status` if you need to report whether the head has local evidence. Missing evidence requires normal CI. Never fabricate a trailer, bypass a failed check or rewrite a published commit just to obtain a receipt.
