# Developing Proof CI

- Use English for documentation and code comments. Keep private notes and signing keys out of version control and packages.
- Run `npm test` for the full suite. Use `node --test test/<file>.test.js` while iterating. The project has no runtime dependencies.
- In an enrolled trusted clone, stage only the intended changes and use the normal Git commit flow. The hook runs the approved tests and includes the signed result. For earlier feedback, use `node bin/proof-ci.js prepare` after staging. Matching results are reused at commit time.
- Use `node bin/proof-ci.js status` to inspect the current head before pushing a feature branch. Missing evidence falls back to hosted CI. Never copy a trailer between commits, suppress a test failure or change trust policy to make a check pass.
- Keep the verifier independent of PR code. Changes to receipt scope, policy validation and signing behavior should include a regression test using real Git or cryptographic operations.
- Use focused, conventional commits. See [the hook guide](docs/hooks.md) for trusted onboarding and [the security model](SECURITY.md) before running code from another contributor.
