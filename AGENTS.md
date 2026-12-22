# Developing Proof CI

- Use English for documentation and code comments. Keep private notes and signing keys out of version control and packages.
- Run `npm test` for the full suite. Use `node --test test/<file>.test.js` while iterating. The project has no runtime dependencies.
- Run `npm ci` once, then `npm run typecheck` after changing `bin/`, `scripts/` or `src/`. TypeScript checks the JavaScript in strict mode through JSDoc comments and emits nothing. Keep these files as directly runnable JavaScript. Types do not validate policies, receipts or API responses, so keep the runtime checks.
- In an enrolled trusted clone, stage only the intended changes and use the normal Git commit flow. The hook runs the approved tests and includes the signed result. For earlier feedback, use `node bin/proof-ci.js prepare` after staging. Matching results are reused at commit time.
- Use `node bin/proof-ci.js status` to inspect the current head before pushing a feature branch. Missing evidence falls back to hosted CI. Never copy a trailer between commits, suppress a test failure or change trust policy to make a check pass.
- Once an agent's changes have merged into `main` or the designated branch for follow-up work, promptly remove the agent's temporary worktree with `git worktree remove <path>` to free disk space. First confirm the worktree is no longer in use and has no uncommitted changes or local files worth keeping.
- Keep the verifier independent of PR code. Changes to receipt scope, policy validation and signing behavior should include a regression test using real Git or cryptographic operations.
- Use focused, conventional commits. See [the hook guide](docs/hooks.md) for trusted onboarding and [the security model](SECURITY.md) before running code from another contributor.
