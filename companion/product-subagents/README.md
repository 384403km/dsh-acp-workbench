# dsh-plugin-product-subagents

**English** | [简体中文](README.zh.md)

Role-based **Codex / Claude Code / ACP** subagent providers for the DeepSeek
Harness. Turns external agent CLIs into durable, continuable subagents with a
declarative role library, per-role product permissions, delegation with a
permission ceiling, and cross-platform process launching.

## Features

- **Continuable children** — one-shot sync or async continuable (control with
  `send_message`, `list_agents`, `interrupt_agent`; attach synchronously with
  `product_wait`).
- **Session continuity** — a child's remote product session survives idle
  disposal and process restarts (durable registry + log markers; claude/codex
  resume by id, ACP reconnects).
- **Declarative roles** (`roles/*.json`) — `general` (default), `code-review`,
  `explore` (never delegates), `debug`. Delegation defaults ON; a role can ban
  it. An unknown role is rejected; only an omitted role selects `general`.
- **Two-layer permission model** — the relay model is always a read-only
  pipe; `permissionMode` (`readonly` / `default` / `full`) applies to the
  remote product and is mapped to each product's own CLI flags.
- **Permission ceiling** — a child can never spawn a descendant with more
  permission than it has.
- **Any ACP agent** — add Cursor (`agent acp`), CodeBuddy (`cbc --acp`),
  Gemini (`gemini --acp`) and more via `config.providers`; no code needed.
- **Resource management** — idle disposal, configurable timeouts, concurrency
  cap.
- **Windows wrappers** — tasks go over stdin, preserving long, multiline text and shell metacharacters.

## Install

This is the workbench fork of [product-subagents](https://github.com/shaokeyibb/dsh-plugin-product-subagents), retaining its MIT license. Installing by package name alone may select a different build. Download the matching archive from [workbench releases](https://github.com/384403km/dsh-acp-workbench/releases):

```powershell
$bridge = (Resolve-Path .\dsh-plugin-product-subagents-0.4.1-workbench.5.tgz).Path
dsh plugin --profile desktop add "file:$bridge"
```

Use a compatible DSH profile, Node.js, and at least one installed and authenticated product CLI. Adjust `desktop` for a different profile and restart the selected profile after activation. To customize the bundle, merge overrides at the `product-subagents` id in that profile's `cordis.patch.yml` and restate the config keys you want to keep.

## Quick start

In a session, the model has six tools:

| Tool | Purpose |
|---|---|
| `product_delegate` | delegate a task under a role (sync or continuable) |
| `product_roles` | list the role library |
| `product_submit` | per-child bridge (continuable children only) |
| `subagent_progress` | status + internal trace of one child |
| `product_wait` | block until a child settles, return its answer |
| `product_agents` | provider availability + live children |

```
product_delegate provider=codex role=explore background=true task="List the test entry points without changing files."
```

Pass the returned `childId` to `product_wait` as `subagent_id`. If Codex is unavailable, use `product_agents` to select a detected provider.

## Configuration

```yaml
config:
  providers: { cursor: { type: acp, command: agent, args: [acp] } }
  idleTimeoutMs: 600000       # settled children release their remote session
                              # after this idle period (0 disables)
  maxConcurrentChildren: 8    # cap on simultaneous continuable children
  rolesDir: <path>            # declarative role library (default: roles/)
  registryPath: <path>        # durable remote-session registry
  providerNamespace: product-subagents
                              # namespace for the ids registered on
                              # ctx.subagents; '' registers the bare keys
```

### Provider ids

`claude-code`, `codex`, `acp` (and any `config.providers` key) stay the names
you use in roles and in `product_delegate` — but they are also the ids the
official `@deepseek-ai/dsh-subagent-claude-code` / `-codex` / `-acp` plugins
register under, and the harness rejects a duplicate provider id hard enough to
fail the whole profile's plugin tree at boot.

So on `ctx.subagents` this plugin registers namespaced, plugin-owned ids —
`product-subagents:claude-code` and friends — and both plugins can live in one
profile. This only changes the harness-wide `subagent` tool's provider names;
nothing in this plugin's own surface moved. Set `providerNamespace: ''` to
register the bare keys again (safe only where no official product subagent
plugin is loaded).

## Roles and permissions

Each role file:

```json
{
  "id": "code-review",
  "description": "Review code for bugs, security, maintainability (read-only).",
  "provider": "claude-code",
  "permissionMode": "readonly",
  "allowDelegation": true,
  "instructions": "You are a code reviewer. READ-ONLY: never modify files. …"
}
```

- `permissionMode` maps to product flags: `readonly` (claude
  `--permission-mode plan` / codex `--sandbox read-only`), `full` (claude
  `--dangerously-skip-permissions` / codex
  `--dangerously-bypass-approvals-and-sandbox`).
- **The relay model never gets write-capable tools**, in every role.
- **Delegation is capped**: `readonly < default < full`; a child cannot spawn
  a descendant with a higher mode.

## Custom ACP providers

`config.providers` accepts any ACP-capable CLI — the generic bridge handles a
persistent process, `session/load` resume, and dead-process reconnect:

```yaml
providers:
  cursor:    { type: acp, command: agent, args: [acp] }    # Cursor CLI
  codebuddy: { type: acp, command: cbc, args: [--acp] }    # CodeBuddy
  gemini:    { type: acp, command: gemini, args: [--acp] } # Gemini CLI
  opencode:  { type: acp, command: opencode, args: [acp] } # opencode
```

Providers appear in the delegation enum only when their command is detected
on `PATH`. Built-ins (`claude-code`, `codex`, `acp`) can be overridden with
the same keys.

## Continuation and permissions

- Custom Codex and Claude wrappers must read prompts from stdin. Codex receives `-` for both first and resumed turns. Claude runs with `-p --output-format stream-json --verbose`.
- On hosts with managed activations, set `directAcp: true` for a direct ACP relay. Continue the child with `send_message`. A lost connection can only resume if the ACP provider supports `session/resume` or `session/load`. Ambiguously delivered turns are not automatically replayed.
- Set `providers.<name>.timeoutMs` for startup or individual prompt deadlines (default 300000 ms). `idleTimeoutMs` controls only the disposal of settled sessions.
- The bundled `general` role requests `full` access. Use `explore` for read-only work. A missing or invalid custom `general` falls back to read-only, without delegation. Generic ACP permission requests are cancelled; the external CLI still controls its actual isolation and access.

## Development and compatibility

From the workbench repository root on Node.js 24+, run `npm ci`, then `npm run test:companion`. Offline tests exercise process exit, split UTF-8, deadlines, cancellation, role boundaries and a local echo peer over the real ACP SDK. Tool registration uses a fixture when DSH is absent. No signed-in product is required. Package with `npm pack ./companion/product-subagents`.

The compatibility matrix in `package.json` is inherited metadata, not a new verification of all historical DSH releases, platforms or live providers.

## License

MIT
