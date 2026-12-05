# DSH Agent Workbench

Open a native subagent conversation in the right sidebar while keeping its parent chat visible. The workbench shows the active parent's children, their status and latest output. Each local child has its own input, and the host delivers completed results to the original parent.

[中文使用说明](README.zh.md)

## Install

The workbench was verified with DeepSeek Harness Desktop 0.2.2-rc.5. Download the workbench package and, for continuable external agents, the companion product-subagents package. [Releases](https://github.com/384403km/dsh-acp-workbench/releases)

```powershell
$workbench = (Resolve-Path .\dsh-plugin-agent-workbench-0.1.5.tgz).Path
dsh plugin --profile desktop add "file:$workbench"

# Optional companion for external agents
$bridge = (Resolve-Path .\dsh-plugin-product-subagents-0.4.1-workbench.4.tgz).Path
dsh plugin --profile desktop add "file:$bridge"
```

Check that the selected profile activates `dsh-plugin-agent-workbench` and, if installed, `dsh-plugin-product-subagents` in `dsh.profile.bundles`. Keep the host's native subagent UI active for sidebar conversations. Restart the profile after enabling the packages.

## Use

1. Delegate from the parent chat. For an external backend, check availability with `product_agents` and delegate with `product_delegate` and `background=true`.
2. Click **工作台** at the top of the parent chat, then **打开** on the child. Send follow-ups in the child's right-sidebar input.
3. Use **停止** for an individual child. Use **归档** to archive a finished conversation and **恢复** to return it to the list. **整页** opens the two-pane workbench.

The [Chinese guide](README.zh.md#配置外部-acp-后端) includes a portable ACP configuration example. The companion package preserves the upstream MIT notice and includes direct session continuation plus the Windows multiline argument fix. [Upstream product-subagents](https://github.com/shaokeyibb/dsh-plugin-product-subagents)

## Skill: when to delegate (`acp`)

`skills/acp/SKILL.md` is the decision layer for this workbench. It answers two questions the tools cannot answer for themselves: when to hand work to an external agent instead of doing it inline, and when to run a four-way acceptance round. Triggers, hard thresholds, refusal rules and fallbacks are written as concrete conditions, not as capability descriptions.

Install it as a local DSH skill:

```powershell
New-Item -ItemType Directory -Force "$env:USERPROFILE\.dsh\skills\acp" | Out-Null
Copy-Item .\skills\acp\SKILL.md "$env:USERPROFILE\.dsh\skills\acp\SKILL.md"
```

The round commands assume the acceptance toolchain (`verify.py`, `archive.py`, `check_ledger.py`, `run_round.py`) sits in an `acp\` directory inside the workspace. Change the one workspace path at the top of the skill when running it elsewhere.

## Practice projects

- [ECHO / 回声](examples/echo/) compares a DSH native run and a DSH + ACP run. Two additional Codex versions explore pulse timing and grid-based puzzles.
- [Lumina optics lab](examples/lumina/) is a related experiment with two standalone implementations. Compare prism dispersion, lenses, waveguides, and measurement tools side by side.

## Build

Use Node.js 24 or later for the development tests.

```sh
npm ci
npm run build
npm test
npm pack
npm pack ./companion/product-subagents
```
