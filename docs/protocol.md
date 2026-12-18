# Proof CI receipt protocol v1

## Policy

The verifier reads the exact Git blob at `BASE:.proof-ci.json`. The policy is a UTF-8 JSON object of at most 65,536 bytes. A check grants each listed key permission to attest to any of that check's listed environments. Keep separate checks for distinct trust levels.

```json
{
  "version": 1,
  "repository": "example/widget",
  "checks": {
    "unit": {
      "command": "node --test",
      "maxAgeSeconds": 86400,
      "publicKeys": ["<replace with the output of proof-ci keygen>"],
      "environments": [
        { "platform": "linux", "arch": "x64", "node": "24.11.1" }
      ]
    }
  }
}
```

Use `proof-ci init` for a working key. Repository names match the exact GitHub `owner/name` spelling. Check names use 1–64 ASCII letters, digits, underscores or hyphens and start with a letter or digit. Lifetime is an integer from 1 through 604800 seconds. Keys are unpadded base64url of an Ed25519 DER SubjectPublicKeyInfo. The three environment strings match Node's `process.platform`, `process.arch` and `process.versions.node` exactly. All listed fields are required. Unknown policy fields fail validation. The SHA-256 digest covers the entire policy blob, including whitespace.

## Local issuance

1. Resolve the base and HEAD to commits. Require the base to be an ancestor of HEAD and check Git status for staged, unstaged and untracked files.
2. Reject changes between those commits to `.proof-ci.json`, `.github/workflows/` or `.github/actions/`. Load the named check from the base and confirm the key and environment.
3. Execute the policy command from the root via the system shell. Require zero exit status. Verify again that the checkout is clean and the two refs are unchanged.
4. Sign a success receipt. Store its compact form in the worktree's Git directory and output a marker. A failed run emits no signed result. Previously distributed receipts remain usable until expiry or invalidation.

## Wire format

The compact token is `proof-ci.v1.PAYLOAD.SIGNATURE`. Both variable segments use unpadded base64url. The payload is UTF-8 JSON. The Ed25519 signature covers the ASCII bytes of `proof-ci.v1.` followed by the encoded payload. Verify the original bytes without parsing and re-serializing them for signature computation. Tokens over 4096 characters are rejected.

| Signed field | Value |
| --- | --- |
| `repository`, `check` | Exact policy repository and case-sensitive check identifier |
| `base`, `head` | Tested Git commit object IDs |
| `tree` | Git tree object ID of the tested head |
| `policyHash` | Lowercase hex SHA-256 of the base policy blob |
| `signer` | Enrolled public key in policy encoding |
| `environment` | Exact approved platform, architecture and Node version |
| `passedAt` | Integer Unix timestamp in seconds, reported by the signer |
| `result` | Literal `passed` |

The PR body carries one standalone line per check.

```html
<!-- proof-ci:unit proof-ci.v1.PAYLOAD.SIGNATURE -->
```

The marker is public. No private key, hostname, test logs or command text is included. Reject missing or duplicate markers for the requested check. A copied token can be reused for the exact same inputs within its lifetime. It does not bind to an author or PR number.

## GitHub decision

Only a `pull_request` event with identical head, base and workflow repository names is eligible. The actual checkout must be the event's merge commit, with the event's base and head as its two parents in that order. Its tree must equal the signed head tree. This action expects 40-character GitHub commit IDs.

Load the policy from the base commit and reject protected changes as above. Require a valid signature from an approved key, matching input fields, an approved environment, a passing result and `0 <= now - passedAt < maxAgeSeconds`. Any missing data or mismatch returns `skip=false`. Verification does not execute the command or use the network.

Both event revisions are fixed by the event. The verifier makes no query for the latest state of a branch, key registry or PR. See [Security](../SECURITY.md).

## Optional signed Git trailers (v2)

A check can explicitly set `"allowTreeReceipts": true`. Omission or false keeps exact-commit verification. If v1 fails, the verifier may then accept a single line from the PR head commit message in this form.

```text
Proof-CI: v2.CHECK.KEY_INDEX.ENVIRONMENT_INDEX.UNIX_SECONDS.SIGNATURE
```

The decimal indexes select the check's zero-based public key and environment from the base policy. The signature is unpadded base64url Ed25519 over the UTF-8 bytes of this compact JSON array, with no whitespace, using JavaScript JSON.stringify serialization.

```text
["proof-ci.tree.v2",repository,check,base,tree,policyHash,publicKey,platform,arch,node,unixSeconds,"passed"]
```

All values except the numeric timestamp are strings. The verifier reconstructs them using the base policy, event base and head tree. The same age, repository, protected paths and merge-tree checks still apply. Multiple v2 lines for one check invalidate that check's tree evidence. Independent valid v1 evidence takes precedence.

This mode signs the staged file tree before the commit ID exists. It permits reuse across different commit IDs that have identical trees and the same signed inputs. Keep it disabled for checks that depend on history, author, message, branch name, commit ID or other unmeasured inputs. The trailer becomes part of permanent Git history and includes the check name, policy indexes, timestamp and signature.
