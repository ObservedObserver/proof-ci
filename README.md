# Proof CI

**English** | [简体中文](README.zh-CN.md) | [日本語](README.ja.md) | [한국어](README.ko.md) | [Español](README.es.md) | [Français](README.fr.md) | [Português (Brasil)](README.pt-BR.md)

![Proof CI cuts your CI bill by about 90%. An example bill for 1,000 pull request updates drops from $180 to $10 on GitHub and from $70 to $14 on Vercel, a pilot. The total falls from $250 to $24.](assets/hero.png)

**Stop paying GitHub Actions to re-run tests your trusted machine just passed.**

Proof CI lets enrolled developer and agent machines sign local test results at commit time. GitHub Actions verifies the signature in a few seconds and skips the redundant install, build, and test steps. Across our own repositories, that cuts hosted CI spend by about 90%, and over 99% on heavier matrices.

[Why Proof CI](#why-proof-ci) | [How much you save](#how-much-you-save) | [How it works](#how-it-works) | [Trust model](#trust-model) | [Quick start](#add-proof-ci-to-another-project) | [Commands](#commands)

## Why Proof CI

Hosted CI used to be an easy bill to ignore. Humans write and push at human speed. Even on an active team, the number of commits and pull requests per day stays modest, so re-running the full test suite on GitHub for every update was a fair trade.

Coding agents changed that math. Once agents are working in a repository (writing patches, fixing failures, opening and updating PRs), a single repo can easily see hundreds of commits and pull request updates in a day. Hosted CI stops being pocket change and starts scaling right alongside agent output.

Turning CI off is not an option, either. When agents are shipping changes at that volume, automated checks are what keep the codebase from breaking. You still need the tests to run. You just should not have to pay cloud runners to run them a second time after your own machine already did.

Proof CI shifts part of that verification onto machines you already trust and pay for. You check a trust policy into your base branch listing approved signing keys, test commands, and environments. When an agent or developer commits on an enrolled machine, a Git hook runs the approved checks and writes a signed receipt into the commit message. GitHub Actions checks the signature in seconds and skips the duplicate work. Forks, unapproved keys, stale receipts, moved bases, and edits to protected files all fall straight back to normal cloud CI.

In this repository, the pull request for release 0.3.0 [skipped all six test jobs](https://github.com/ObservedObserver/proof-ci/actions/runs/51255915911) after an 8-second receipt check.

## How much you save

### GitHub Actions

![Bar chart comparing GitHub billed minutes before and with Proof CI. 10, 30 and 60 minutes each drop to 1 minute, which saves 90%, 96.7% and 98.3%.](assets/savings.png)

GitHub bills each job in whole minutes. Checking a receipt only takes a few seconds, so it bills as one Linux minute whether your suite takes ten minutes or two hours.

When coding agents are pushing updates all day, 1,000 pull request runs is not a year of CI; it can happen in a week or two. Here is what 1,000 PR updates cost in a private repository:

| CI on each update | Without Proof CI | With a valid receipt | Saved |
| --- | ---: | ---: | ---: |
| 10 min on Linux | $60 | $6 | 90% |
| 30 min on Linux | $180 | $6 | 96.7% |
| 60 min on Linux | $360 | $6 | 98.3% |
| 60 min each on Linux, Windows and macOS | $4,680 | $6 | 99.87% |

These figures use [GitHub's list prices](https://docs.github.com/en/billing/reference/actions-runner-pricing) as of December 2026, before any included minutes ($0.006/min for Linux, $0.010/min for Windows, and $0.062/min for macOS). The last row assumes one trusted local pass stands in for all three platforms. That fits teams whose agents already validate each platform in local sandboxes. If you rely on CI to cover the other platforms, keep those jobs on GitHub and save on the one you run locally. You choose this for each check.

Your actual savings depend on how many runs carry a valid receipt. Runs without one, and any checks you choose to keep on GitHub, cost the same as before. On public repositories where standard runners are free, you save queue and run time instead of money.

### Vercel (pilot)

Vercel also bills builds in whole minutes, from [$0.014 per minute](https://vercel.com/docs/pricing) on a standard machine. The [preview pilot](docs/vercel.md) builds drafts on your machine and uploads the result, so Vercel only processes the upload. We estimate one billed minute for that, which takes a five-minute build from $0.070 to $0.014, or 80% less. The pilot also runs two short GitHub jobs per push, about $0.004 in total. Once a PR is ready for review, Vercel builds it from source as usual.

The bill at the top of this page combines both for 1,000 updates, each with a 30-minute Linux CI run and a five-minute draft preview. GitHub drops from $180 to $10, which is $6 for receipt checks and $4 for preview jobs. Vercel drops from $70 to $14.

## How it works

![Flow diagram. You commit, tests run locally and the pass gets signed. After a push, GitHub checks the signature. If it is valid, the full CI is skipped and billed as 1 minute. Anything else runs the full CI as usual.](assets/how-it-works.png)

Because the receipt travels inside the commit message itself, there is no service to host and nothing external to upload. In GitHub Actions, the verifier inspects the GitHub event and local Git objects directly and never executes code from the pull request.

The receipt is one line in the commit message. This one is from the 0.3.0 release, with the signature shortened.

```text
Proof-CI: v2.unit.0.0.1798003467.DstEDKUH5F...UZLLBA
```

The signature covers the repository, check, base commit, file tree, policy, key, environment, time and result. If any of them does not match, the full CI runs. See the [receipt protocol](docs/protocol.md) for the exact rules.

### Which commits skip CI

![Flowchart. Proof CI checks each commit before CI starts. It asks whether the signer is trusted, the CI version is current and the code is the same. If all answers are yes, CI is skipped and billed as 1 minute. If any answer is no, the full CI runs as usual.](assets/routing.png)

Proof CI sits in front of your normal CI and checks each pull request commit. One failed check is enough to run the full CI. Trusted and untrusted developers can work in the same repository, because trust applies to the signer and not to the repository.

**Receipts are tied to a CI version.** Being trusted is not enough on its own. Each receipt records the exact base commit and policy it was tested against. If your workflow, test command or anything else on the base branch has changed since then, the receipt no longer matches and the latest CI runs in full. Nobody can pass with a result from an older CI setup.

## Features

![Features. On GitHub Actions, a valid receipt skips install, build and tests, so 30 minutes becomes 1 minute. In the Vercel pilot, draft previews build locally and 5 minutes becomes 1 minute. Signing is automatic, CI is the fallback, agents can read JSON results and there is nothing to host.](assets/features.png)

Proof CI requires only Node.js 22+ and Git, with zero runtime dependencies. The CLI needs no GitHub API token, and CI never holds a signing secret.

## Trust model

Proof CI is built on explicit trust delegation, not remote attestation. A signature proves that an approved key attested to a passing check for a specific file tree, base, and policy; it cannot independently prove what ran on a machine controlled by that signer.

Only enroll people and machines you trust to make that assertion, and keep platform-specific, release, or security-sensitive checks on GitHub. Pull requests from forks always run your full cloud CI. Read [Security](SECURITY.md) before enabling skips.

## Add Proof CI to another project

Install a reviewed CLI package first: check out the `v0.3.0` tag of Proof CI, run `npm pack`, and install it globally with `npm install --global ./proof-ci-0.3.0.tgz`. Then, in a Node project with a GitHub origin and an npm lockfile, run:

```sh
proof-ci init --tree --workflow
```

Review the generated policy and [workflow](docs/github-actions.md), and make sure the local and fallback commands match your suite. Merge the setup PR through ordinary CI, then run `git fetch origin main` and `proof-ci install` in each trusted clone. If you already have a test workflow, omit `--workflow` and wire the verifier into that job instead.

See the [Git hook guide](docs/hooks.md) for opting checks into signed file trees and enrolling developer keys. Once installed, you and your agents commit, push, and open PRs as usual, with the signed result traveling in a short Git trailer. Checks that depend on exact commit identity can use the exact-commit mode below.

## Exact-commit mode

In a project you control, initialize a policy with its exact GitHub repository name:

```sh
proof-ci init example/widget
```

This creates a local private key if needed and writes `.proof-ci.json` with your public key, a `unit` check, and your current OS, CPU architecture, and exact Node version. Review the generated command (default: `node --test`), make sure it fails when no tests are discovered, and keep your local and CI commands aligned.

Commit the policy and [install the workflow](docs/github-actions.md) on the target branch through ordinary CI. On a subsequent branch that includes the latest base in its history, commit your work, prepare dependencies, and run:

```sh
git fetch origin main
proof-ci run unit --base origin/main
proof-ci verify unit --base origin/main
```

`run` streams test logs to stderr and prints a single HTML comment to stdout. Paste that comment on its own line in the PR description. It holds a public, signed receipt tied to that commit, so a new commit requires a new receipt. Any missing, expired, or invalid receipt leaves normal CI enabled.

For a local-only trial, pass a committed local base branch such as `--base main`. The CLI never pushes branches or edits PRs.

## Commands

| Command | Behavior |
| --- | --- |
| `proof-ci init [OWNER/REPO] [--tree] [--workflow]` | Infer the GitHub repository from origin, optionally enable trailers and write a workflow. |
| `proof-ci install [CHECK...] [--base REF] [--manual]` | Configure automatic checks. Defaults to `unit` and `origin/main`. |
| `proof-ci uninstall` | Remove the managed hook and local configuration. |
| `proof-ci prepare` | Run or reuse staged checks before commit, with JSON output for [agents](docs/agents.md). |
| `proof-ci status` | Verify the current HEAD trailers against the configured local base and print JSON. |
| `proof-ci keygen` | Create a signing key if missing and print only its public key on stdout. |
| `proof-ci run CHECK --base REF` | Run one approved check from the Git root, sign success and print its marker. |
| `proof-ci verify CHECK --base REF` | Validate the cached local receipt against the current checkout. A nonzero exit means it cannot be reused. |
| `proof-ci marker CHECK --base REF` | Verify and print the cached receipt as a PR comment marker. |
| `proof-ci body CHECK --base REF` | Read a PR description from stdin, replace that check's marker and write the updated description to stdout. |

The default signing key lives at `~/.proof-ci/signing.pem`. Set `PROOF_CI_KEY` to a private file **outside the checkout** if you want a dedicated key. Cached receipts are stored under `proof-ci/` inside the Git directory, keeping generated output out of your working tree.

## Optional Vercel previews

You can also [set up draft previews](docs/vercel.md) for a trusted static or Next.js project. A separate pre-push hook builds a committed snapshot in Docker, and a main-branch workflow posts a Preview link and commit status (falling back to a hosted Vercel build on a miss or once the PR is marked ready). This pilot requires GitHub and Vercel access on the developer machine and stays independent of the test-receipt workflow.

## Develop Proof CI

In a trusted clone of this repository with Node 22+ and Git, run:

```sh
npm run setup
```

Running the tests or hook requires no global install or dependencies (the optional `npm run typecheck` requires `npm ci` first). Setup installs a commit hook from your locally fetched `origin/main` inside the Git directory. If the base policy does not recognize your key or environment, setup prints a public enrollment request to share for review; once merged, fetch the updated base and re-run setup. Never share your private key. Contributors without an enrolled device can run `npm test` and rely on ordinary CI.

For same-repository PRs into `main`, [our workflow](.github/workflows/test.yml) checks the receipt before allocating the test matrix, while a separate job always runs the type check. Forks, missing or invalid receipts, and protected changes trigger all six jobs. Every push to `main` independently tests Linux, Windows, and macOS Intel on Node 22 and 24, since a local pass does not certify every platform.

## Further reading

- [GitHub Actions integration](docs/github-actions.md) covers installation, automation, and fallback behavior.
- [Receipt protocol and policy](docs/protocol.md) specifies the exact inputs and acceptance rules.
- [Agent integration](docs/agents.md) explains JSON status commands and repository instructions for coding agents.
- [Changelog](CHANGELOG.md) lists each release and upgrade notes.
- [Security](SECURITY.md) covers key custody, review, and limitations.

Licensed under [Apache-2.0](LICENSE).
