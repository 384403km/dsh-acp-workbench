import type { Puzzle } from './types';

export function parseLevel(
  name: string,
  objective: string,
  hint: string,
  rows: readonly string[],
): Puzzle {
  const height = rows.length;
  if (height === 0) {
    throw new Error(`Level "${name}" has no rows.`);
  }

  const width = rows[0].length;
  if (width === 0) {
    throw new Error(`Level "${name}" has empty rows.`);
  }

  let start: { x: number; y: number } | null = null;
  let exit: { x: number; y: number } | null = null;

  for (let y = 0; y < height; y += 1) {
    const row = rows[y];
    if (row.length !== width) {
      throw new Error(
        `Level "${name}" row ${y} has width ${row.length}, expected ${width}.`,
      );
    }

    for (let x = 0; x < width; x += 1) {
      const cell = row[x];
      if (cell === 'S') {
        if (start !== null) {
          throw new Error(`Level "${name}" has multiple start tiles (S).`);
        }
        start = { x, y };
      } else if (cell === 'X') {
        if (exit !== null) {
          throw new Error(`Level "${name}" has multiple exit tiles (X).`);
        }
        exit = { x, y };
      }
    }
  }

  if (start === null) {
    throw new Error(`Level "${name}" is missing a start tile (S).`);
  }
  if (exit === null) {
    throw new Error(`Level "${name}" is missing an exit tile (X).`);
  }

  return {
    name,
    objective,
    hint,
    rows,
    width,
    height,
    start,
    exit,
  };
}

export const levels: readonly Puzzle[] = [
  parseLevel(
    '01 · 初响',
    '让回声停在压板 a 上，替自己守住 A 门',
    '按 E 录制走到 a 再按 E 回起点，回声会停在终点格',
    [
      '#############',
      '#.....#.....#',
      '#.a...#..X..#',
      '#.....#.....#',
      '###.#####A###',
      '#...........#',
      '#.###...###.#',
      '#S..........#',
      '#############',
    ],
  ),
  parseLevel(
    '02 · 双阶留声',
    '先借回声穿 A 门进中庭，再由回声定格 b 开 B 门',
    '录制时先踩 a 停顿约一秒，再去 b 结束录制',
    [
      '#############',
      '#.....#.....#',
      '#.a...#..X..#',
      '#.....#.....#',
      '#.##.####B###',
      '#S....A.....#',
      '#.##.########',
      '#..b..#######',
      '#############',
    ],
  ),
  parseLevel(
    '03 · 共振继电',
    '与回声同时压齐双板 a 过 A 门，再合压双板 b 过 B 门',
    '录制先守上翼 a 数拍再直下停 b；回放贴门压板即可迈入',
    [
      '#############',
      '#....a#######',
      '#.###.#######',
      '#.#...#..#..#',
      '#S...aA.bB.X#',
      '#.#...#..#..#',
      '#.###.#######',
      '#....b#######',
      '#############',
    ],
  ),
  parseLevel(
    '04 · 脉动回廊',
    '配合 12 拍电网周期安排回声留守，依次穿越 A、B 门',
    '电网第 8..11 拍致死；回声须在 a 守过首波脉冲后再去 b',
    [
      '#############',
      '#S.~.a##X.~.#',
      '#.##..###!#.#',
      '#.#b..###!!.#',
      '#.#########B#',
      '#.#!!##.....#',
      '#.#!!##.###.#',
      '#..~~.A.....#',
      '#############',
    ],
  ),
];
