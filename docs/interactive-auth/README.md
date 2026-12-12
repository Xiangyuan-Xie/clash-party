# Maintaining the interactive authentication builds

The design notes in this folder are drafts, not submitted upstream. Discuss
both proposals with maintainers before opening any pull request. Do not
attach real challenge payloads, credentials, configs or private server logs.

## Review order

1. Mihomo: compare the official Alpha branch with pr/openvpn-challenges.
   Review the wire formats and in-memory peer tests first.
2. Compare pr/auth-broker against pr/openvpn-challenges. Review lifecycle,
   controller separation, private stdin key and process-bound permissions.
3. Compare feature/interactive-auth against pr/auth-broker for URL-test
   suppression. Rebase a fresh review branch on the accepted dependency.
4. Party: compare pr/auth-service against upstream/smart_core for optional
   capability detection, private transport and queue tests.
5. Compare feature/interactive-auth against pr/auth-service for core startup,
   sandboxed IPC, translations and the desktop dialog. Never propose the
   personal distribution changes as an upstream dependency.

## Refresh and verify

Keep clean mirror refs separate from smart_core (workflow host).
Run upstream-check manually or on Mondays at 01:17 UTC. Enable Actions in
the fork if necessary. Reports use an ephemeral merge, not a push. Patch
equivalence is a hint only. Inspect upstream feature coverage, credentials
and error behavior before retiring any patch. Never automate conflict
resolution. Merge verified upstream changes into a new candidate and test
before updating release/personal. Do not publish from a mirror branch.

Keep the core main branch unchanged. Before mirroring Alpha remotely,
disable upstream release jobs in the fork: pushing Alpha may publish a
prerelease. The archived feature/openvpn-mfa is only a regression reference.

Use Go tests with with_gvisor and run the race detector on the session broker.
For Party install with pnpm install --frozen-lockfile --ignore-scripts, install
hooks with pnpm run hooks:install, run pnpm run review, pnpm test and
pnpm exec electron-vite build. Use the matching Electron runtime for a real UI
test. Test old cores, cancellation, concurrent requests and tray-only mode.

## Private builds

From smart_core dispatch build-core with a reviewed full core SHA, or
build-party with that SHA and the reviewed full Party release/personal SHA.
The latter builds both together on macOS ARM64. Bump personal-core.json and
the version constants in both workflows for a new release. Check the module
list, lockfile hash and binary checksums before accepting an artifact.
For local builds use PERSONAL_CORE_DIR pointing to the extracted trusted core
artifact, and PERSONAL_CORE_SHA256 verified independently from its build.
Use PERSONAL_CORE_ONLY=1 with node scripts/prepare.mjs for staging checks only.
Normal preparation also resolves official Alpha, Smart and other resources.

Do not run the inherited official release workflow or create release tags.
The zipped application is for isolated testing only. Never install it over
the signed application. Require Developer ID signing and notarization first,
then verify Keychain reads, config backup and TUN authorization before cutover.
If migration fails, quit the test app and restore the signed original and
the untouched user data snapshot. Do not change setuid bits manually.
