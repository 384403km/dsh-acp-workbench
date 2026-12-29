# DSH Agent Workbench

Open a native subagent conversation in the right sidebar while keeping its parent chat visible. The workbench shows the active parent's children, their status and latest output. Each local child has its own input, and the host delivers completed results to the original parent.

[中文使用说明](README.zh.md)

## Install

Previous versions were exercised on DeepSeek Harness Desktop 0.2.2-rc.5. Version 0.1.6 is tested with isolated browser fixtures and local protocol peers, not your signed-in providers. Download the workbench archive and, for external agents, the matching companion archive from the same release. [Releases](https://github.com/384403km/dsh-acp-workbench/releases)

```powershell
$workbench = (Resolve-Path .\dsh-plugin-agent-workbench-0.1.6.tgz).Path
dsh plugin --profile desktop add "file:$workbench"

# Optional companion for external agents
$bridge = (Resolve-Path .\dsh-plugin-product-subagents-0.4.1-workbench.5.tgz).Path
dsh plugin --profile desktop add "file:$bridge"
```

Check that the selected profile activates `dsh-plugin-agent-workbench` and, if installed, `dsh-plugin-product-subagents` in `dsh.profile.bundles`. Keep the host's native subagent UI active for sidebar conversations. Restart the profile after enabling the packages.

## Use

1. Delegate from the parent chat. For an external backend, check availability with `product_agents` and pass the detected `provider`, a role and `background=true` to `product_delegate`. For example, use `provider=codex role=explore` for a read-only inspection.
2. Click **工作台** at the top of the parent chat, then **打开** on the child. Send follow-ups in the child's right-sidebar input.
3. Use **停止** for an individual child. Use **归档** to archive a finished conversation and **恢复** to return it to the list. **整页** opens the two-pane workbench.

The [Chinese guide](README.zh.md#配置外部-acp-后端) includes a portable ACP configuration example. The companion package preserves the upstream MIT notice and includes direct session continuation plus the Windows multiline argument fix. [Upstream product-subagents](https://github.com/shaokeyibb/dsh-plugin-product-subagents)

`product_agents` checks for a command and local authentication hints, not live account access. Set `providers.<name>.timeoutMs` for startup and prompt timeouts (default 300000 ms), separately from `idleTimeoutMs`. ACP clients cancel permission prompts; the remote CLI still controls its own access. Reconnecting requires `session/resume` or `session/load`. A timed-out task is not automatically sent twice.

Custom Codex and Claude wrappers must read the task from stdin, not only positional arguments. If browser storage is unavailable, archive changes are temporary.

## Skill: when to delegate (`acp`)

`skills/acp/SKILL.md` is the decision layer for this workbench. It answers two questions the tools cannot answer for themselves: when to hand work to an external agent instead of doing it inline, and when to run a four-way acceptance round. Triggers, hard thresholds, refusal rules and fallbacks are written as concrete conditions, not as capability descriptions.

Install it as a local DSH skill:

```powershell
New-Item -ItemType Directory -Force "$env:USERPROFILE\.dsh\skills\acp" | Out-Null
Copy-Item .\skills\acp\SKILL.md "$env:USERPROFILE\.dsh\skills\acp\SKILL.md"
```

The round commands assume the acceptance toolchain (`verify.py`, `archive.py`, `check_ledger.py`, `run_round.py`) sits in an `acp\` directory inside the workspace. This external toolchain is not distributed here and is not required for delegation or the tests below.

## Practice projects

- [ECHO / 回声](examples/echo/) compares a DSH native run and a DSH + ACP run. Two additional Codex versions explore pulse timing and grid-based puzzles.
- [Lumina optics lab](examples/lumina/) is a related experiment with two standalone implementations. Compare prism dispersion, lenses, waveguides, and measurement tools side by side.

## Build

Use Node.js 24 or later for the development tests.

```sh
npm ci
npm run build
npm test
npm run test:companion
npm pack
npm pack ./companion/product-subagents
```

For the optional browser tests, install Chromium or point `CHROMIUM_PATH` at an existing executable, then run `npm run test:browser`. The offline fixture exercises the built client, including drafts, cancellation, retries, archives and resizing. It does not use a real account. Each example has its own lockfile. From the repository root in PowerShell 7:

```powershell
# Skip this installation if CHROMIUM_PATH is set.
npx playwright install chromium --only-shell
npm run test:browser
Get-ChildItem examples/echo,examples/lumina -Directory | ForEach-Object {
    if (Test-Path (Join-Path $_.FullName 'package-lock.json')) {
        Push-Location $_.FullName
        try { npm ci && npm test && npm run build; if ($LASTEXITCODE) { throw "Example failed" } }
        finally { Pop-Location }
    }
}
npm run test:examples
```
