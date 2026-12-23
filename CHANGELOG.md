# Changelog

## 0.3.0

The first tagged release. Policies, signing keys and receipts from 0.2.0 keep working. Repositories, developers and the action can upgrade in any order.

### Added

- `proof-ci init --workflow` writes a pinned GitHub Actions workflow and infers the repository from origin.
- Installation prints an enrollment request when the policy does not recognize a key or environment.
- Optional [Vercel previews](docs/vercel.md) for static and Next.js projects (pilot).
- The action's log line says why it chose to run CI. When both receipt types are allowed, it gives a reason for each.
- `proof-ci preview status` includes a `detail` for failed worker phases. It omits command arguments and output.

### Fixed

- A commit no longer fails when the hook's Node executable or CLI has been moved or removed. The hook prints a notice and leaves the check to CI.
- Tests started by the hook in a linked worktree can use their own Git repositories.

### Security

- The preview coordinator accepts only the exact signature encoding that signing produces. It previously accepted alternative spellings of a valid signature. No way to forge a signature through them is known.

### Upgrade from an earlier version

Upgrade the CLI once per machine. In a trusted Proof CI checkout, run:

```sh
git fetch origin tag v0.3.0
git switch --detach v0.3.0
npm pack
npm install --global ./proof-ci-0.3.0.tgz
```

Then upgrade each repository.

1. In the workflow, replace the pinned `ObservedObserver/proof-ci` commit with the one in [the example](examples/pull-request.yml). Merge this through ordinary CI. Workflow changes always run the full checks. Open branches need the updated base before their receipts count again.
2. In each trusted clone, refresh the hook with the Node version approved in `.proof-ci.json`. Repeat any check names or options from the original installation.

   ```sh
   git fetch origin main
   proof-ci install
   ```

3. If the repository uses Vercel previews, follow the [preview upgrade](docs/vercel.md#upgrade). An installed `.github/proof-ci/preview.mjs` is a copy and does not update with the CLI.
