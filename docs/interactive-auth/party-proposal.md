# RFC: optional interactive authentication in Clash Party

Some networks request user input after a verified OpenVPN control connection.
Can Party own this interaction instead of requiring platform-specific dialogs
in a networking core?

A capability probe enables a private channel only for a compatible attached
core. Electron main owns the temporary credential and queue, never passing
the credential to a renderer. A sandboxed independent window displays plain
text, a deadline and one masked answer field. Closing cancels; stopping the
core drops all requests. No subscription fields or changes to older cores.

Review the optional service and fake-core tests first, followed by UI,
localization and an opt-in connection to the child lifecycle. Simulate
requests with synthetic events, expired deadlines, disconnection and
overlapping prompts, without a live gateway. No custom build source or
distribution changes are required upstream. Is this division of
responsibility acceptable to maintainers?
