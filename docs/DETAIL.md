# Deep OpenCode — `opencode-free` route

Use OpenCode's free-tier models inside DeepSeek Harness. OpenCode's gateway
refuses free models to any client that is not OpenCode itself, so this plugin
runs a real, managed `opencode serve` process and delegates each turn to it:
the request genuinely originates from OpenCode, and the free models resolve.
No API key is involved.

## What you get

- **Provider route `opencode-free`** in the model selector, listing whatever
  free models your installed OpenCode version currently serves — discovered
  from the running server, never hard-coded.
- **One managed server per project directory**, so a session's agent works in
  its own project; sessions keep continuity across turns (configurable).
- **DSH tools callable from inside OpenCode** through an authenticated
  loopback bridge: the delegated agent can invoke the harness tools for the
  current request through the normal executor, journal, and approval path.
- **Permission routing** through DSH approval policies when available;
  unanswered permission or form requests fail the turn closed rather than
  silently allowing.

## Safety posture

- The managed server binds loopback only — a non-loopback `host` config
  value is sanitized back to `127.0.0.1`, and the reported listening URL is
  accepted only on loopback.
- The tool bridge listens on `127.0.0.1` behind a per-load bearer token,
  refuses browser origins, caps request bodies and per-turn tool calls, and
  only executes while the owning harness step is open.
- Spawns use argument arrays, never shell strings. Discovery diagnostics
  write inside the Harness home unless an absolute path is configured.

Requires the OpenCode v2 CLI on your `PATH`. Pick provider **opencode-free**
in the model selector to use it.
