# ECHO / 回声

> 你刚刚做过的事，正在重新发生。

一款从零实现的本地 Web 小游戏：俯视角霓虹暗房里的「循环解谜 + 潜行」。
每个循环约 6 秒，回卷重开时，你上一轮的**逐帧行动轨迹**会变成一只「回声」精确重演：
它会替你压住机关、持续吸引追猎者，也会改变下一轮的空间与时间。

![诱饵关实机画面](docs/gameplay.png)

- 技术栈：Vite + React 18 + TypeScript（strict）+ Canvas 2D + Web Audio API
- 零外部图片 / 音频 / 字体依赖，所有视听均为代码生成
- 60fps 固定时间步长（60Hz）+ `requestAnimationFrame`

## 运行

```bash
npm ci
npm run dev      # http://localhost:5191
npm run build    # tsc --noEmit + vite build
npm test         # vitest：核心规则 / 回声复现 / 重置 / 关卡可解性
```

## 操作

| 键 | 作用 |
| --- | --- |
| `WASD` / 方向键 | 移动 |
| `Space` / `Shift` | 冲刺（每个循环 1 次） |
| `Enter` / 点击 | 开始 / 继续 / 再来一次 |
| `R` | 立即重开当前关卡（零延迟） |
| `M` | 静音 / 取消静音 |

## 核心玩法

1. **一个循环 = 一次真正的成本。** 屏幕右上角是循环预算。每次回卷（6 秒到时，或被追猎者抓住）都会消耗一个循环，并把这一轮的行动烧录成新的回声。
2. **回声会重演，不只是拖尾。** 回声按 tick 精确复现你上一轮的位置：你走过的路线，它一秒不差地再走一遍。它会压住压力板、撑开闸门、成为追猎者的目标；它不能替你捡碎片。
3. **追猎者只追「最近的躯体」。** 你的过去可以当诱饵。被抓住并不可耻——被抓那一瞬间的轨迹也会成为回声，停在它面前，替你拖住它。
4. **用过去解现在的题。** 第一关让回声替你踩住机关；第二关让回声当诱饵；第三关要两个回声同时压住两处机关才能开门；第四关两层机关、两个追猎者，四个循环一次机会。
5. 失败（预算耗尽 / 最后一轮被抓）后按 `R` 立即重开，所有回声、碎片、机关、计时彻底重置。

## 工程边界

```
src/game/            模拟内核（无 DOM、无渲染、确定性）
  sim/world.ts       固定 60Hz tick：移动/碰撞/压力板/门/碎片/追猎者/循环状态机
  sim/echo.ts        回声录制与回放采样（echoPosAt）
  sim/collision.ts   轴分离圆-矩形碰撞
  fixedStep.ts       固定步长累加器 + delta 钳制
  engine.ts          主循环、hitstop、屏幕状态、HUD 快照、事件分发、调试接口
  types.ts           内核 / 引擎 / 渲染器 / React 外壳之间的唯一契约
  levels.ts          4 个手工设计关卡（纯数据）
  audio.ts           Web Audio 程序化音效
  input.ts           键盘采样（对齐固定 tick）
src/render/          Canvas 2D 渲染器（只读 FrameView，不 import 模拟内核）
src/App.tsx + ui/    React 外壳：标题、HUD、结算（低频快照，不驱动游戏循环）
tests/               Vitest：回声精准复现、循环状态机、重置、碰撞、可解性
```

渲染器只接收引擎每帧构建的 `FrameView`；React 只接收约 12Hz 的 `HudSnapshot`。
游戏循环与逐帧状态完全不在 React 状态里。

## 调试接口

开发时 `window.__ECHO_DEBUG__` 暴露 `getState()` / `press(code)` / `key(code, down)` /
`loadLevel(i)` / `skipIntro()` / `pauseSim(bool)` / `step(n)` / `renderNow()`，
供自动化验收读取当前屏幕、循环、玩家/回声/追猎者位置、门与碎片状态，并可确定性推进模拟。

## 验收

发布副本通过 TypeScript 类型检查、生产构建和 25 项 Vitest 测试，其中包含四关的确定性通关验证。[两组对照与复做说明](../)
