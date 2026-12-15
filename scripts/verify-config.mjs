// Pins resolveConfig's sanitization: the Host passes configuration without a
// schema, so hostile or mistyped values must degrade to safe defaults —
// loopback-only bind, finite timers, bounded session counts — instead of
// reaching spawn(), setInterval, or a socket verbatim.
import assert from 'node:assert/strict'
import { resolveConfig } from '../lib/index.js'

const LOOPBACK = new Set(['127.0.0.1', 'localhost', '::1'])

// Defaults survive an absent or empty configuration.
assert.equal(resolveConfig(undefined).host, '127.0.0.1')
assert.equal(resolveConfig({}).port, 0)
assert.equal(resolveConfig({}).turnTimeoutMs, 900_000)

// A non-loopback bind host is never honored.
for (const host of ['0.0.0.0', '192.168.1.5', 'evil.example.com', '', 42, null]) {
  const resolved = resolveConfig({ host })
  assert.ok(LOOPBACK.has(resolved.host), `host ${String(host)} must fall back to loopback, got ${resolved.host}`)
}
assert.equal(resolveConfig({ host: 'localhost' }).host, 'localhost')
assert.equal(resolveConfig({ host: '::1' }).host, '::1')

// Ports clamp into the valid range instead of reaching spawn verbatim.
assert.equal(resolveConfig({ port: -1 }).port, 0)
assert.equal(resolveConfig({ port: 70000 }).port, 65_535)
assert.equal(resolveConfig({ port: 51733.9 }).port, 51733)
assert.equal(resolveConfig({ port: Number.NaN }).port, 0)
assert.equal(resolveConfig({ port: '51733' }).port, 0)

// Timers stay finite; zero keeps its documented "disabled" meaning where the
// option has one, and a non-positive startup timeout falls back.
assert.equal(resolveConfig({ turnTimeoutMs: 0 }).turnTimeoutMs, 0)
assert.equal(resolveConfig({ turnTimeoutMs: -5 }).turnTimeoutMs, 0)
assert.equal(resolveConfig({ turnTimeoutMs: Number.NaN }).turnTimeoutMs, 900_000)
assert.equal(resolveConfig({ startupTimeoutMs: 0 }).startupTimeoutMs, 120_000)
assert.equal(resolveConfig({ catalogTimeoutMs: Number.POSITIVE_INFINITY }).catalogTimeoutMs, 60_000)
assert.ok(resolveConfig({ sessionIdleTtlMs: 2 ** 40 }).sessionIdleTtlMs <= 2_592_000_000)
assert.equal(resolveConfig({}).sessionIdleTtlMs, 604_800_000)
assert.equal(resolveConfig({}).sessionTurnGraceMs, 172_800_000)

// Session bounds stay usable.
assert.equal(resolveConfig({ maxSessionMappings: 0 }).maxSessionMappings, 1)
assert.equal(resolveConfig({ maxSessionMappings: 3.7 }).maxSessionMappings, 3)
assert.ok(resolveConfig({ maxSessionMappings: 10 ** 9 }).maxSessionMappings <= 4096)

// Booleans reject truthy strings; an empty command falls back.
assert.equal(resolveConfig({ reuseSessions: 'false' }).reuseSessions, true)
assert.equal(resolveConfig({ bridgeHarnessTools: 0 }).bridgeHarnessTools, true)
assert.equal(resolveConfig({ opencodeCommand: '  ' }).opencodeCommand, 'opencode')
assert.equal(resolveConfig({ opencodeCommand: '/usr/local/bin/opencode' }).opencodeCommand, '/usr/local/bin/opencode')

console.log('verify-config: all assertions passed')
