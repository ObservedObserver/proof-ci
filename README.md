# Proof CI

Run a check on a trusted developer machine. A Git hook can sign it automatically when you commit. GitHub Actions can skip the corresponding install and test steps when the result matches the proposed merge.

Proof CI uses Node.js 22 or newer, Git and Ed25519. It needs no runtime dependencies, server, API token for the CLI, or signing secret in CI. The verifier reads the event and Git objects locally.

**Trust model** · An approved key holder can assert that a test passed. Only enroll people and machines you trust to do that. A signature cannot establish what actually ran on a machine controlled by the signer. Read [Security](SECURITY.md) before enabling skips.

## Automatic mode

Follow the [Git hook setup](docs/hooks.md) to opt a check into signed file trees and enroll a developer key. After setup, run `proof-ci install` once in each trusted clone. Commit, push and open PRs as usual. The signed result travels in a short Git trailer. Checks that depend on commit identity can keep using the exact-commit mode below.

## Exact-commit mode

From this checkout, install the CLI and run the test suite.

```sh
npm install --global .
npm test
```

In a project you control, initialize a policy with its exact GitHub repository name.

```sh
proof-ci init example/widget
```

This creates a local private key if needed and writes `.proof-ci.json` with the public key, a `unit` check, the current OS, CPU architecture and exact Node version. Review the generated command. The default is `node --test`. Ensure your suite reports failure when no tests are discovered. Keep your local and CI commands aligned.

Commit the policy and [install the workflow](docs/github-actions.md) on the target branch. Use ordinary CI for this setup change. On a subsequent branch with the latest base in its history, commit your work, prepare dependencies and run:

```sh
git fetch origin main
proof-ci run unit --base origin/main
proof-ci verify unit --base origin/main
```

`run` sends test logs to stderr and prints one HTML comment on stdout. Paste the entire comment on its own line in the PR description. It contains a public, signed receipt. A new commit needs a new receipt. A missing, expired or invalid receipt leaves the normal CI path enabled.

For a local-only trial, use a committed local base branch such as `--base main`. The CLI never pushes a branch or edits a PR.

## Commands

| Command | Behavior |
| --- | --- |
| `proof-ci init OWNER/REPO [--tree]` | Create a starter policy. Use `--tree` to allow Git trailers. |
| `proof-ci install [CHECK...] [--base REF] [--manual]` | Configure automatic checks. Defaults to `unit` and `origin/main`. |
| `proof-ci uninstall` | Remove the managed hook and local configuration. |
| `proof-ci prepare` | Run or reuse staged checks before commit, with JSON output for [agents](docs/agents.md). |
| `proof-ci status` | Verify the current HEAD trailers against the configured local base and print JSON. |
| `proof-ci keygen` | Create a signing key if missing and print only its public key on stdout. |
| `proof-ci run CHECK --base REF` | Run one approved check from the Git root, sign success and print its marker. |
| `proof-ci verify CHECK --base REF` | Validate the cached local receipt against the current checkout. A nonzero exit means it cannot be reused. |
| `proof-ci marker CHECK --base REF` | Verify and print the cached receipt as a PR comment marker. |
| `proof-ci body CHECK --base REF` | Read a PR description from stdin, replace that check's marker and write the updated description to stdout. |

The default key is `~/.proof-ci/signing.pem`. Set `PROOF_CI_KEY` to a private file **outside the checkout** to use a dedicated key. Receipts live in the Git directory under `proof-ci/`. Keep generated output outside the working tree.

## Further reading

- [GitHub Actions integration](docs/github-actions.md) covers installation, automation and fallback.
- [Receipt protocol and policy](docs/protocol.md) specifies the exact inputs and acceptance rules.
- [Security](SECURITY.md) covers key custody, review and limitations.

Licensed under [Apache-2.0](LICENSE).
