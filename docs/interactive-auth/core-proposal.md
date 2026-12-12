# RFC: interactive authentication for OpenVPN without a GUI dependency

OpenVPN deployments may issue CRV1 (one fresh connection with an opaque state)
or CR_TEXT (a response on the authenticated control stream). A generic failed
dial is not enough for either case. Could we add an optional context-bound
challenge handler, independent of the adapter and all platform UI code?

Proposed review units: wire handling and synthetic TLS server tests, an
optional session broker with a private local API, then health-check suppression
for idle password-based tunnels. Existing configurations require no changes.
No handler means an explicit error on a required challenge, never bypass.

The ordinary controller is inappropriate for answers: this channel must be
process-scoped, separately authenticated, inaccessible from TCP, and canceled
on owner exit. We propose a private stdin bootstrap and owner-only local
listener. Answers and opaque state are never logged or persisted. Would
maintainers prefer another transport or API naming before merging?

Reproduce without a VPN account: go test ./transport/openvpn -run TestInteractiveLogin
uses an in-memory packet pair, temporary CA and both OpenVPN response modes.
No live accounts, credentials, addresses or real traces are necessary.
