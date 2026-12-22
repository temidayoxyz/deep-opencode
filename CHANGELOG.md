# Changelog

## 0.3.0

### Added

- `formFallback` configuration (`cancel` by default, or `fail`). When no
  `deep-opencode/form` handler is connected, an unanswerable native form is now
  settled through OpenCode's cancel route with an explanatory message, so the
  agent continues without the answer instead of ending the turn.
  `fail` preserves the previous `INTERACTION_REQUIRED` behavior.

### Fixed

- A pending form with no handler previously killed the whole turn even though
  OpenCode supports cancelling it; the form is now cancelled and the turn
  completes. A form event without an id reports `PROTOCOL`, not a misleading
  interaction error.

## 0.2.0 — 2026-12-15

Ecosystem quality overhaul (branch `ecosystem-overhaul`).

### Fixed

- **Configuration sanitization:** the plugin exports no config schema, so
  values now degrade safely at resolve time — the managed server's bind host
  is forced to loopback (a non-loopback `host` was previously honored
  verbatim), ports clamp to 0–65535, timers must be finite (a NaN catalogue
  timeout previously polled forever), session bounds are clamped, and
  non-boolean flags fall back to defaults.
- Diagnostics report paths are contained: relative `diagnosticsPath` values
  that escape the Harness home now fall back to the default location.
- The listening URL parsed from the child's stdout is accepted only on
  loopback hosts.
- Session/request/form ids are URL-encoded in API paths, so a hostile
  server-supplied id cannot traverse into a different route.
- Transport failures, connection refusals, and invalid-JSON responses are
  classified as bridge errors (`TRANSPORT`/`PROTOCOL`) instead of leaking
  raw `fetch` TypeErrors and `SyntaxError`s; caller aborts keep their
  identity.
- Catalogue refresh bounds non-finite timeouts to the default instead of
  polling indefinitely.
- Bridge environment setup rejects malformed `OPENCODE_CONFIG_CONTENT`
  with a clean error (no raw environment echo) and validates that plugin
  entries are strings.
- The session-reclaim sweep cadence is capped so an oversized idle TTL
  cannot collapse `setInterval` into a busy loop.

### Added

- Unified terminal icon (`./icon` export) — the plugin previously shipped
  none and showed the host fallback.
- `scripts/verify-config.mjs` and `scripts/verify-manifest.mjs`, wired into
  `verify:offline`; `engines.dsh` declared; Plugins-page detail document;
  `LICENSE` added to the published `files` (it was missing, so packed
  installs shipped without it).

### Documentation

- Install instructions corrected to the Plugins page (no unverifiable CLI
  claims, no placeholder local paths); broken `README.zh.md` link removed;
  loopback security posture documented.

### Tests

- Full offline verification suite passes, including the new config and
  manifest checks. Typecheck and build pass; `lib/` artifacts refreshed.
  Live verification scripts (server/bridge/agent) were not run — they
  require a working OpenCode install and free-model availability.
