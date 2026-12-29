# dsh-plugin-product-subagents

[English](README.md) | **简体中文**

面向 DeepSeek Harness 的**基于角色的 Codex / Claude Code / ACP 子代理插件**。把外部 Agent CLI 变成持久、可续聊的子代理:声明式角色库、按角色的产品权限、带权限天花板的委派、跨平台进程启动。

## 功能

- **可续聊子代理** — 同步 one-shot 或异步连续式(用 `send_message` / `list_agents` / `interrupt_agent` 控制;用 `product_wait` 同步 attach)。
- **会话连续性** — 子代理的远程产品会话在空闲释放与进程重启后仍可恢复(持久注册表 + 日志标记;claude/codex 按 id 恢复,ACP 重连)。
- **声明式角色**(`roles/*.json`)— `general`(默认)、`code-review`、`explore`(禁派)、`debug`。委派默认开启,角色可显式禁止;显式指定未知角色会报错；省略角色才使用 `general`。
- **两层权限模型** — 中继模型永远是只读传话筒;`permissionMode`(`readonly` / `default` / `full`)作用于远程产品,映射到各产品自己的 CLI 标志。
- **权限天花板** — 子代理不能派生出比自己权限更高的后代。
- **任意 ACP Agent** — 通过 `config.providers` 加 Cursor(`agent acp`)、CodeBuddy(`cbc --acp`)、Gemini(`gemini --acp`)等,零代码。
- **资源管理** — 空闲释放、可配超时、并发上限。
- **兼容 Windows 包装器** — 任务正文走标准输入，避免多行文本、命令行长度与转义造成内容变化。

## 安装

这是工作台附带的维护分支，保留 [上游项目](https://github.com/shaokeyibb/dsh-plugin-product-subagents) 的 MIT 许可。直接按包名安装可能拿到不同版本。请从[工作台发布页](https://github.com/384403km/dsh-acp-workbench/releases) 下载匹配的压缩包，用本地路径安装：

```powershell
$bridge = (Resolve-Path .\dsh-plugin-product-subagents-0.4.1-workbench.5.tgz).Path
dsh plugin --profile desktop add "file:$bridge"
```

需要兼容的 DSH profile、Node.js 和至少一个已安装并授权的 CLI。若使用其他 profile，请替换 `desktop`。启用后重新启动相应 profile。需要自定义设置时，在原 profile 的 `cordis.patch.yml` 中合并 `product-subagents` 配置，保留原先需要的字段。

## 快速开始

会话中的模型有六个工具:

| 工具 | 用途 |
|---|---|
| `product_delegate` | 按角色委派任务(同步或连续式) |
| `product_roles` | 列出角色库 |
| `product_submit` | 子代理内部桥(仅连续式子代理) |
| `subagent_progress` | 单个子代理的状态 + 内部 trace |
| `product_wait` | 阻塞直到子代理结算,返回答案 |
| `product_agents` | Provider 可用性 + 活跃子代理 |

```
product_delegate provider=codex role=explore background=true task="只读查看这个项目的测试入口并列出相关文件。"
```

使用返回的 `childId` 作为 `product_wait` 的 `subagent_id`。若没有 Codex，先用 `product_agents` 选择实际可用的后端。

## 配置

```yaml
config:
  providers: { cursor: { type: acp, command: agent, args: [acp] } }
  idleTimeoutMs: 600000       # 结算后的子代理闲置超过此时长则释放远程会话(0 禁用)
  maxConcurrentChildren: 8    # 同时存在的连续式子代理上限
  rolesDir: <path>            # 声明式角色库目录(默认 roles/)
  registryPath: <path>        # 持久化远程会话注册表
  providerNamespace: product-subagents
                              # 注册到 ctx.subagents 的 id 命名空间;
                              # 设为 '' 则注册裸 key
```

### Provider id

`claude-code`、`codex`、`acp`(以及任何 `config.providers` 的 key)仍然是你在角色和
`product_delegate` 里使用的名字 —— 但它们同时也是官方
`@deepseek-ai/dsh-subagent-claude-code` / `-codex` / `-acp` 插件注册用的 id,而 harness 对重复的
provider id 会直接报错,并且这个报错会让整个 Profile 的插件树在启动时加载失败。

因此本插件注册到 `ctx.subagents` 上的是带命名空间的、插件自有的 id ——
`product-subagents:claude-code` 等 —— 两个插件可以共存于同一个 Profile。这只改变 harness 全局
`subagent` 工具里看到的 provider 名字,本插件自己的接口没有任何变化。若要恢复裸 key,设置
`providerNamespace: ''`(仅在没有加载官方产品子代理插件时才安全)。

## 角色与权限

每个角色文件:

```json
{
  "id": "code-review",
  "description": "审查代码的缺陷、安全与可维护性(只读)。",
  "provider": "claude-code",
  "permissionMode": "readonly",
  "allowDelegation": true,
  "instructions": "你是代码审查员。只读:绝不修改文件。…"
}
```

- `permissionMode` 映射到产品标志:`readonly`(claude `--permission-mode plan` / codex `--sandbox read-only`)、`full`(claude `--dangerously-skip-permissions` / codex `--dangerously-bypass-approvals-and-sandbox`)。
- **中继模型任何角色都拿不到可写工具**。
- **委派有天花板**:`readonly < default < full`;子代理不能派生出权限更高的后代。

## 自定义 ACP Provider

`config.providers` 接受任意讲 ACP 的 CLI —— 通用桥负责持久进程、`session/load` 恢复与死进程重连:

```yaml
providers:
  cursor:    { type: acp, command: agent, args: [acp] }    # Cursor CLI
  codebuddy: { type: acp, command: cbc, args: [--acp] }    # CodeBuddy
  gemini:    { type: acp, command: gemini, args: [--acp] } # Gemini CLI
  opencode:  { type: acp, command: opencode, args: [acp] } # opencode
```

只有命令在 `PATH` 上被检测到,Provider 才会出现在委派枚举里。内置三件套(`claude-code` / `codex` / `acp`)可用同名键覆盖。

## 续聊与权限

- 自定义 Codex、Claude 包装器必须从标准输入读取任务正文。Codex 的首轮与续聊均使用 `-`；Claude 使用 `-p --output-format stream-json --verbose`。
- 新版宿主可用 `directAcp: true` 直连 ACP。后续用 `send_message` 继续原子会话。只有支持 `session/resume` 或 `session/load` 的后端才能在断线后恢复。不确认是否送达的任务不会自动重发。
- `providers.<名称>.timeoutMs` 控制启动或单次任务的期限，默认 300000 毫秒。`idleTimeoutMs` 只控制结算后的会话回收。
- 自带 `general` 使用 `full` 权限。只读检查请明确选 `explore`。若自定义目录缺少有效的 `general`，回退到只读且禁止继续委派。通用 ACP 拒绝交互授权；实际隔离和访问范围仍由外部程序决定。

## 开发与验证

从工作台源码仓库根目录用 Node.js 24+ 执行 `npm ci` 和 `npm run test:companion`。测试包括进程退出、UTF-8 分块、取消、超时、角色边界以及用真实 ACP SDK 连接本地回显程序；没有宿主时用工具注册夹具。不需要模型账号。打包用 `npm pack ./companion/product-subagents`。

`package.json` 的兼容表是这条维护分支继承的声明，不代表每个历史版本、平台或在线后端都在这次发布中重新实测过。

## License

MIT
