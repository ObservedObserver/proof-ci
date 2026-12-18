# Security model

Proof CI lets maintainers delegate the authority to report a passing check to a set of Ed25519 key holders. A key holder can sign an arbitrary assertion. A local process running as the same user may also be able to read the private key. The verifier authenticates the assertion and matches its scope. It cannot independently observe test execution.

## Before enabling skips

Installing a commit hook authorizes automatic execution on **every branch and linked worktree** in the clone. Use a separate clone without credentials for untrusted code. Test scripts and imported code can change under an unchanged policy. Install the CLI outside the checkout from a reviewed package. Enable `allowTreeReceipts` only when identical file trees are interchangeable across commit identities. The signed trailer is public and persists in Git history.

- Run only code you trust on a signing machine. Never run an external contribution on a developer machine with access to a signing key. Copying a fork into a team branch does not make the code trustworthy.
- Protect the policy, workflow, verifier, package scripts and test definitions with review. Pin external actions to reviewed revisions. Enforce mandatory checks independently if a contributor can change workflow logic.
- Use a dedicated key per developer or isolated runner. Keep it outside source control, shared caches, build output and CI. Limit access with file permissions or the operating system's ACL. The CLI creates a PEM file with mode 0600 where supported. It is unencrypted.
- Only approve environments that can stand in for the specific CI check. Keep deployment, release signing, sensitive integrations and platform-specific validation on controlled infrastructure.
- Keep the fallback runnable. Test it with a missing marker and a fork. Never interpolate PR text into a shell command. Avoid running untrusted code under a privileged event such as `pull_request_target`.

## What a receipt omits

A clean Git status before and after execution cannot account for ignored files, hidden index changes, temporary edits, downloaded dependencies, external services or machine state. The environment describes the CLI's OS family, CPU architecture and Node runtime. It does not measure the OS image, native toolchain, shell commands, browser, environment variables or the actual test runner. The policy command defines success through its exit code. Ensure that it detects missing tests and failures. A compromised clock or signer can misstate completion time.

## Revocation

Remove a compromised public key from every affected base policy and issue a fresh key. Stop accepting cached results, cancel outstanding runs and require new checks against the updated base. Review merges since the suspected compromise. A historical event still refers to its original base policy. A previously green GitHub check does not expire automatically. Disable the skip condition in the enforced workflow during an incident.

## References

GitHub describes [untrusted checkout risks](https://docs.github.com/en/actions/reference/security/secure-use) and [required status check sources](https://docs.github.com/en/repositories/configuring-branches-and-merges-in-your-repository/managing-protected-branches/about-protected-branches). The [Node.js crypto reference](https://nodejs.org/api/crypto.html) documents the signing primitives.
