---
name: acp
description: 多代理派活与四路验收的决策层（ACP）。当任务该交给外部 CLI agent（codex / cursor / antigravity / dsh 第二进程）而不是本会话自己硬扛时用：多文件改造、跨模块重构、跑构建与测试、代码审查、互不依赖的并行子任务、要「另一家怎么看」的第二意见、批量格式化或长文本压缩。也用于四路同一口径产出后的验收流水线（450 汉字口径 → verify / archive / check_ledger / run_round）。不用于：跟主人对话本身、方案判断与定调、单文件小改、需要逐步判断的活。
---

# ACP · 派活与验收的决策层

**这套东西的问题从来不是能力，是「想不起来用」。** 所以本技能只有一件事：把「什么时候用」写成判据，而不是写成能力介绍。

工作区：`C:\Users\jad21\Documents\deepseek-harness\default-workspace\acp\`
规范：同目录上一级 `ACP-fourway-acceptance-spec-v0.3.md`（v0.1 / v0.2 保留，别覆盖）

---

## 0. 三问（3 秒内答完，答不上就别派）

1. **这活能独立成件、产物可验收吗？** 不能 → 自己干。
2. **我留给自己做的是判断力还是苦力？** 留判断、甩苦力 → 派。
3. **派出去比我干更快或更好吗？** 否 → 不派。

三问全过才动手。过不了就别派——派出去比自己做还慢的活，是最常见的浪费。

---

## 1. 派活决策表

派之前先 `product_agents` 看一眼谁在线（当前本机：codex / cursor / antigravity / dsh 四家可用，claude-code 没装）。

| 症状（真实出现的任务长相） | 判据 | 走哪条 |
|---|---|---|
| 改 ≥3 个文件、跨模块重构、改完要跑测试 | 苦力 + 可验收 | `subagent_codex`（改代码、跑构建最强） |
| 只要挑毛病 / 审 diff / 找安全与可维护性问题 | 只读 | `subagent_codex`（任务里写死「只读，不许改任何文件」） |
| 快速摸清一个陌生代码库、读一堆文件 | 只读 | `subagent_codex` 或 `product_delegate` role=`explore` |
| 互不依赖的 2+ 件活（各自独立文件、独立目录） | 并行 | 同时起多个 `subagent_codex` / `subagent_cursor`，一条消息里一起发 |
| 要「另一家怎么看」：同一问题想听第二种实现 | 交叉验证 | 单路派一家，回来我自己比对（**不必**开四路流水线） |
| 干完还要追问、中途要改方向 | 会话要活 | `subagent`（可 `send_message` 续）或 `product_delegate`（durable、可续） |
| 一次性、产物明确、不要追问 | 一锤子 | `subagent_codex` / `subagent_cursor` / `subagent_agy`（**这三个跑完就断，不能追问**） |
| 要指定权限档（只读 / 默认 / 全权） | 权限可控 | `product_delegate` + role |

**硬阈值（省得每次纠结）**：预计改动 ≥3 个文件 或 干活 >10 分钟 或 要跑构建/测试 → 派；单文件、几十行以内、一句话能说清的 → 自己干。

⚠️ **`code-review` / `explore` 两个 role 默认绑 claude-code，本机没装**（`command "claude" not found`）。用它们必须显式传 `provider: "codex"`，否则直接失败。嫌麻烦就用 `subagent_codex` 加一句只读约束。

---

## 2. 不派的红线

| 不派 | 原因 |
|---|---|
| 跟主人对话本身 | 永远不外包 |
| 方案选择、验收判断、定调 | 判断是我的活，不是苦力 |
| 单文件小改、改个参数、跑个现成命令 | 派出去握手时间比干活长 |
| 涉凭据 / 系统级 / 不可逆操作（删数据、改注册表、停服务） | 工人权限不透明，出事了归属不清 |
| 需要我每一步判断的活（增量式调试、边看边改） | 工人一口气干完，中途插不上话 |

---

## 3. 四路验收：只在两种情况下开

### 触发（满足其一才开）

- 主人明说：**「四路」「多路对比」「同一题跑一遍」「验收」**
- 要**验规则本身**：改完 `verify.py` / `archive.py` / 判据口径，需要回归
- 要**验某后端的服从性**：字数口径、首末 marker、禁工具 / 禁改文件 / 禁联网 这些硬约束到底守不守

**日常写作不开流水线。** 主人只要一篇稿子时，四路是纯浪费。

### 口径（别改，改就是新轮）

- 字数：**450 个汉字，不计标点**（码位 U+3400–U+4DBF 与 U+4E00–U+9FFF）
- 形状：标记行 → 正文 → 标记行，首末行严格等于 marker，不得粘连标点
- 验收带：**405–495 PASS / 338–404 与 496–562 WARN / 低于 338 或高于 562 FAIL**
- 硬约束原样下发：**禁止工具调用、禁止改文件、禁止联网**

### 顺序（错一步整轮作废）

1. **先冻结判据**：`id` / `keywords` / `min_hits` / `severity` / `frozen_at`（带时区 ISO8601）五项齐全，存成 JSON；按 `acp/templates/dispatch.md` 填冻结记录表
2. **再派单**：四路各拿一份「下发正文」，marker 各不同（`FOUR-DSH-29` / `FOUR-AGY-29` / `FOUR-CURSOR-29` / `FOUR-CODEX-29`）
3. **收回原文**，一字不改地落到 `raw\`
4. **一键跑完**：

```powershell
cd C:\Users\jad21\Documents\deepseek-harness\default-workspace
python -X utf8 acp\tools\run_round.py --raw raw\FOUR-DSH-29.md --raw raw\FOUR-AGY-29.md `
  --raw raw\FOUR-CURSOR-29.md --raw raw\FOUR-CODEX-29.md `
  --round R20261201-01 --topic "题面" --topic-rule templates\topic-rule.json
```

它依次跑 verify → archive → check_ledger → summary_report，产物落 `acp\runs\<round>\`。

5. 报主人时给三样：**台账路径**、**每路判定**、**SUSPECT/WARN 的具体原因**。

### 退出码

`0` 通过 / `2` FAIL 或冲突 / `3` SUSPECT / `1` 参数错误

---

## 4. 已知坑（踩过，别重踩）

1. **证据封顶**：`evidence_level != complete` 时判定最多 SUSPECT。要 PASS 必须真开事件采集。
2. **同路径并发写**：两个工人写同一个文件会后写覆盖先写（真发生过）。派活按**文件所有权**切分，别让两路碰同一路径。
3. **旧标记只算权威正文**：迟到事件不加分。
4. **原文别改**：`archive.py` 以哈希为准，改了会 CONFLICT（退出 2），不会静默覆盖。
5. **控制台编码**：不加 `-X utf8` 中文会乱码；不影响判定结果。
6. **`check_ledger` 不重算语义**：它只查 40 键 + 五条不变式，语义归 `verify.py`。

---

## 5. 工人挂了怎么办

**不排障，降级。** 握手失败 / 认证失败 / 超时 → 立刻自己干，并在汇报里写一行「X 路不可用，已降级」。别在工人身上耗十分钟——那是把苦力变成了新苦力。

---

## 6. 派完必须验收

工人说「做完了」不算数。**产物我看过 / 跑过 / 比对过，才向主人报完成。** 验收是我担，不是工人担。

---

## 自检一句

**我现在自己干，是因为派出去真不划算，还是因为我忘了有工人？**
