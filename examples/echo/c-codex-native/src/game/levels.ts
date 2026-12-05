import type { Level, Rect } from './types'

const roomWalls: readonly Rect[] = [
  { x: 24, y: 24, w: 912, h: 10 },
  { x: 24, y: 506, w: 912, h: 10 },
  { x: 24, y: 34, w: 10, h: 472 },
  { x: 926, y: 34, w: 10, h: 472 },
  { x: 752, y: 34, w: 16, h: 190 },
  { x: 752, y: 316, w: 16, h: 190 },
]

const gate = { x: 752, y: 224, w: 16, h: 92 }
const exit = { x: 816, y: 222, w: 84, h: 96 }

export const LEVELS: readonly Level[] = [
  {
    name: '第一束回声', subtitle: 'FIRST RETURN', objective: '朝右发射，封存回声，再朝下发射。让两个接收器同时亮起。',
    spawn: { x: 218, y: 180 }, startAim: 'right', walls: roomWalls, hazards: [],
    receivers: [{ id: 'A', x: 408, y: 180, radius: 19 }, { id: 'B', x: 218, y: 380, radius: 21 }],
    gate, exit, chargeTicks: 150, echoLimit: 1,
    markers: [{ x: 310, y: 156, text: 'SPACE  发射' }, { x: 136, y: 286, text: 'E 封存后  ↓' }],
  },
  {
    name: '盲区绕行', subtitle: 'AROUND THE BAFFLE', objective: '绕过挡板，试着从上下两侧发射。橙色失稳区会中断本次尝试。',
    spawn: { x: 162, y: 270 }, startAim: 'right',
    walls: [...roomWalls, { x: 282, y: 205, w: 98, h: 130 }, { x: 495, y: 229, w: 106, h: 24 }],
    hazards: [{ x: 524, y: 350, w: 120, h: 43 }],
    receivers: [{ id: 'A', x: 444, y: 110, radius: 23 }, { id: 'B', x: 444, y: 428, radius: 23 }],
    gate, exit, chargeTicks: 96, echoLimit: 1,
    markers: [{ x: 444, y: 157, text: '↑' }, { x: 444, y: 380, text: '↓' }],
  },
  {
    name: '三声部', subtitle: 'THREE VOICES', objective: '封存两道回声，和它们一起点亮三个接收器。每道信号只能点亮一个。',
    spawn: { x: 180, y: 270 }, startAim: 'right',
    walls: [...roomWalls, { x: 312, y: 98, w: 42, h: 126 }, { x: 312, y: 318, w: 42, h: 126 }, { x: 565, y: 148, w: 111, h: 29 }],
    hazards: [{ x: 552, y: 329, w: 100, h: 77 }],
    receivers: [{ id: 'A', x: 490, y: 119, radius: 21 }, { id: 'B', x: 661, y: 270, radius: 21 }, { id: 'C', x: 490, y: 426, radius: 21 }],
    gate, exit, chargeTicks: 55, echoLimit: 2,
    markers: [{ x: 490, y: 222, text: '↑' }, { x: 542, y: 252, text: '→' }, { x: 490, y: 333, text: '↓' }],
  },
  {
    name: '最后一拍', subtitle: 'THE FINAL BEAT', objective: '三条射线分布在不同位置。看时间轴上的发射点，把三次脉冲叠进同一拍。',
    spawn: { x: 174, y: 270 }, startAim: 'right',
    walls: [...roomWalls, { x: 254, y: 187, w: 52, h: 60 }, { x: 253, y: 298, w: 55, h: 65 }, { x: 431, y: 176, w: 40, h: 58 }, { x: 586, y: 189, w: 65, h: 42 }, { x: 592, y: 320, w: 70, h: 32 }],
    hazards: [{ x: 402, y: 311, w: 98, h: 52 }, { x: 681, y: 166, w: 31, h: 66 }],
    receivers: [{ id: 'A', x: 360, y: 109, radius: 20 }, { id: 'B', x: 627, y: 144, radius: 21 }, { id: 'C', x: 538, y: 425, radius: 21 }],
    gate, exit, chargeTicks: 46, echoLimit: 2,
    markers: [{ x: 360, y: 208, text: '↑' }, { x: 529, y: 123, text: '→' }, { x: 538, y: 344, text: '↓' }],
  },
]
