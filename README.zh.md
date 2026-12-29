# DSH 代理工作台

在主聊天旁边打开子代理的原生对话。工作台展示当前主聊天派出的子代理、运行状态和最近输出。每个可续聊的子会话有自己的输入框，任务结论由 DSH 发回原主聊天。

## 安装

本项目先前在 DSH Desktop 0.2.2-rc.5 上验证过。0.1.6 的回归使用隔离的浏览器宿主和本地协议对端，不代表已接入你的在线模型。下载工作台安装包。需要外部代理时，再下载同一版本发布页的桥接包。 [Releases](https://github.com/384403km/dsh-acp-workbench/releases)

```powershell
$workbench = (Resolve-Path .\dsh-plugin-agent-workbench-0.1.6.tgz).Path
dsh plugin --profile desktop add "file:$workbench"

# 使用外部代理时安装桥接包
$bridge = (Resolve-Path .\dsh-plugin-product-subagents-0.4.1-workbench.5.tgz).Path
dsh plugin --profile desktop add "file:$bridge"
```

确认所用 profile 的 `dsh.profile.bundles` 已启用 `dsh-plugin-agent-workbench`，使用外部桥接时也启用 `dsh-plugin-product-subagents`。保留 DSH 内置的子会话组件，以便右栏显示原生对话。启用后重启该 profile。

## 使用

1. 在主聊天里派工。外部后端可先用 `product_agents` 查看可用性，再调用 `product_delegate`，传入可用的 `provider`、相应角色和 `background=true`。例如只读查看项目时使用 `provider=codex role=explore`。
2. 点主聊天顶部「工作台」，再点对应子会话的「打开」。在右栏输入框直接追问，沿用原子会话的上下文。运行时可用宿主提供的排队或插入操作。
3. 「停止」中断当前子会话。「归档」收起旧会话，「恢复」可以重新显示。「整页」可以并排查看两个子会话。

## 配置外部 ACP 后端

先确认对应 CLI 已安装、完成授权，并能从 DSH 的运行环境找到。可按需将以下内容合并到所用 profile 的 `cordis.patch.yml`。已有 `product-subagents` 配置时，在原条目中补齐所需键。

```yaml
- id: product-subagents
  name: 'dsh-plugin-product-subagents'
  config:
    providerNamespace: product-subagents
    directAcp: true
    idleTimeoutMs: 600000
    providers:
      cursor:
        type: acp
        command: agent
        args: [acp]
      antigravity:
        type: acp
        command: agy
        args: [acp]
```

`product_agents` 只检查可执行文件和本地授权线索，不会替你向服务商发起请求。通用 ACP 会拒绝交互式授权请求，实际可访问范围取决于所选 CLI 的配置。`providers.<名称>.timeoutMs` 控制启动或单次任务期限（默认 300000 毫秒），不同于空闲回收时间 `idleTimeoutMs`。只有后端支持 `session/resume` 或 `session/load` 才能在进程中断后继续原会话。超时不会自动重发任务。

自定义 Codex 或 Claude CLI 包装器要从标准输入读取任务，不能只读命令行位置参数。工作台在浏览器拒绝存储时仍可临时归档，但不会宣称已经持久保存。随附桥接包保留上游的 MIT 许可，包含直连续聊和 Windows 多行任务正文的转发修复。 [product-subagents 上游仓库](https://github.com/shaokeyibb/dsh-plugin-product-subagents)

## 技能：什么时候派活（`acp`）

`skills/acp/SKILL.md` 是这套工作台的决策层。它回答工具本身答不了的两个问题：什么时候该把活交给外部代理而不是自己干，什么时候该开四路验收。触发条件、硬阈值、不派红线、工人挂了的退路，全部写成具体条件，不是能力介绍。

装成本地 DSH 技能：

```powershell
New-Item -ItemType Directory -Force "$env:USERPROFILE\.dsh\skills\acp" | Out-Null
Copy-Item .\skills\acp\SKILL.md "$env:USERPROFILE\.dsh\skills\acp\SKILL.md"
```

验收相关命令假定 `acp\` 工具链（`verify.py`、`archive.py`、`check_ledger.py`、`run_round.py`）位于工作区。这些外部脚本不随插件分发；没有它们时仍可正常派活和使用下方测试。

## 实践项目

- [《ECHO / 回声》同题实践](examples/echo/) 以 DSH 原生和 DSH + ACP 为主对照，收录 Codex C、D 两组的脉冲与网格解谜版本作为衍生产物。
- [Lumina 实时光学实验室](examples/lumina/) 收录两版衍生产物，可以动手比较棱镜色散、透镜聚焦、光纤导光和不同的测量工具。

## 构建与验证

开发测试使用 Node.js 24 或更高版本。

```sh
npm ci
npm run build
npm test
npm run test:companion
npm pack
npm pack ./companion/product-subagents
```

浏览器回归单独运行。装好 Chromium（或把 `CHROMIUM_PATH` 指向现有浏览器）后，执行 `npm run test:browser`。它只加载本地编译好的工作台，测试聊天、停止、重试、归档与窗口缩放，不调用真实账号。示例项目在各自目录独立安装依赖；在仓库根目录用 PowerShell 7 执行：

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
