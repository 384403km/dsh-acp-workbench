/**
 * ECHO / 回声 —— 第 1、2 关（手写设计）
 *
 * L1「第一声」教三件事：怎么走、怎么按 Space 把这一轮封成回声、回声能替你按住机关。
 *  逐轮解法：① 走到机关上，立刻 Space 封存；② 等回声走到机关（门因此打开），
 *            然后从门缝穿过，直奔出口。
 *
 * L2「诱饵」教回声的第二种用法：把猎手引开。
 *  逐轮解法：① 先去机关，Space 封存（回声 1 = 按住机关）；
 *            ② 进门缝后贴着猎手视野边缘晃一下再撤回来，Space 封存（回声 2 = 诱饵）；
 *            ③ 回声 2 重演时猎手会去追它，趁机从右侧绕过去进出口。
 */
import type { LevelDef } from '../types';

export const LEVELS_1TO2: LevelDef[] = [
  {
    id: 'level-1',
    name: '第一声',
    subtitle: '先学会留下自己',
    hint: '站上机关，按 Space 结束本轮；下一轮让回声替你按住它。',
    spawn: { x: 140, y: 300 },
    exit: { x: 800, y: 300 },
    plates: [{ x: 420, y: 300 }],
    walls: [
      { x: 40, y: 40, w: 880, h: 12 },
      { x: 40, y: 548, w: 880, h: 12 },
      { x: 40, y: 40, w: 12, h: 520 },
      { x: 908, y: 40, w: 12, h: 520 },
      { x: 620, y: 52, w: 26, h: 188 },
      { x: 620, y: 400, w: 26, h: 148 },
    ],
    gates: [{ x: 620, y: 240, w: 26, h: 160, plateIndexes: [0] }],
    beams: [],
    hunters: [],
    maxEchoes: 2,
    loopSeconds: 6,
  },
  {
    id: 'level-2',
    name: '窄门',
    subtitle: '门开着，但门后有人',
    hint: '回声替你按住机关；猎手只追最近的身体，别贴着它走。',
    spawn: { x: 110, y: 300 },
    exit: { x: 880, y: 300 },
    plates: [{ x: 400, y: 300 }],
    walls: [
      { x: 40, y: 40, w: 880, h: 12 },
      { x: 40, y: 548, w: 880, h: 12 },
      { x: 40, y: 40, w: 12, h: 520 },
      { x: 908, y: 40, w: 12, h: 520 },
      { x: 620, y: 52, w: 26, h: 188 },
      { x: 620, y: 400, w: 26, h: 148 },
    ],
    gates: [{ x: 620, y: 240, w: 26, h: 160, plateIndexes: [0] }],
    beams: [],
    hunters: [{ path: [{ x: 760, y: 120 }, { x: 760, y: 210 }] }],
    maxEchoes: 3,
    loopSeconds: 4.5,
  },
];
