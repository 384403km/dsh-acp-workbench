import { describe, expect, it } from 'vitest';
import { LEVELS } from '../src/game/levels';
import type { LevelDef } from '../src/game/types';
import { playPlan, playScript, type Action, type Plan } from './bot';

/** 五关的确定性解法脚本：不依赖真人手感，用来证明关卡可解 */
const SOLUTIONS: Record<string, Plan | { script: Action[][] }> = {
  'level-1': { rounds: [[{ x: 410, y: 300 }], [{ x: 800, y: 300 }]] },
  'level-2': { rounds: [[{ x: 400, y: 300 }], [{ x: 880, y: 300 }]] },
  'level-3': {
    script: [
      [{ kind: 'move', x: 300, y: 150 }, { kind: 'commit' }],
      [{ kind: 'move', x: 300, y: 450 }, { kind: 'commit' }],
      [{ kind: 'wait', ms: 1500 }, { kind: 'move', x: 860, y: 300 }],
    ],
  },
  'level-4': {
    script: [
      [{ kind: 'move', x: 300, y: 150 }, { kind: 'commit' }],
      [{ kind: 'move', x: 300, y: 450 }, { kind: 'commit' }],
      [{ kind: 'wait', ms: 1500 }, { kind: 'move', x: 780, y: 300 }],
      [{ kind: 'wait', ms: 3800 }, { kind: 'move', x: 860, y: 300 }],
    ],
  },
  'level-5': {
    script: [
      [{ kind: 'move', x: 280, y: 180 }],
      [{ kind: 'wait', ms: 1300 }, { kind: 'move', x: 430, y: 440 }, { kind: 'commit' }],
      [{ kind: 'wait', ms: 2400 }, { kind: 'move', x: 620, y: 420 }],
      [{ kind: 'wait', ms: 4600 }, { kind: 'move', x: 860, y: 300 }],
    ],
  },
};

function assertGeometry(level: LevelDef): void {
  const inBounds = (x: number, y: number): boolean => x >= 35 && x <= 925 && y >= 35 && y <= 565;
  expect(inBounds(level.spawn.x, level.spawn.y), `${level.id} spawn 越界`).toBe(true);
  expect(inBounds(level.exit.x, level.exit.y), `${level.id} exit 越界`).toBe(true);

  for (const plate of level.plates) {
    expect(inBounds(plate.x, plate.y), `${level.id} 机关越界`).toBe(true);
    for (const wall of [...level.walls, ...level.gates]) {
      const inside =
        plate.x > wall.x && plate.x < wall.x + wall.w && plate.y > wall.y && plate.y < wall.y + wall.h;
      expect(inside, `${level.id} 机关压在墙/门里`).toBe(false);
    }
  }

  for (const beam of level.beams) {
    expect(beam.x1 === beam.x2 || beam.y1 === beam.y2, `${level.id} 激光必须轴对齐`).toBe(true);
  }

  for (const hunter of level.hunters) {
    expect(hunter.path.length, `${level.id} 猎手路径至少 2 点`).toBeGreaterThanOrEqual(2);
    for (const point of hunter.path) expect(inBounds(point.x, point.y)).toBe(true);
  }

  expect(level.plates.length, `${level.id} 至少一个机关`).toBeGreaterThan(0);
  expect(level.maxEchoes, `${level.id} 回声额度`).toBeGreaterThanOrEqual(1);
  expect(level.loopSeconds, `${level.id} 单轮时长`).toBeGreaterThanOrEqual(2);
}

describe('手工关卡：几何与可解性', () => {
  it('关卡数量与排序', () => {
    expect(LEVELS.length).toBe(5);
    expect(LEVELS.map((level) => level.id)).toEqual(['level-1', 'level-2', 'level-3', 'level-4', 'level-5']);
  });

  for (const level of LEVELS) {
    it(`${level.id} 几何合法`, () => {
      assertGeometry(level);
    });
  }

  for (const level of LEVELS) {
    it(`${level.id} 有确定性解法`, () => {
      const solution = SOLUTIONS[level.id];
      expect(solution, `${level.id} 缺少解法脚本`).toBeDefined();
      if (!solution) return;

      const result =
        'script' in solution ? playScript(level, solution.script) : playPlan(level, solution as Plan);

      expect(result.failed, `${level.id} 额度耗尽（${result.reason}）`).toBe(false);
      expect(result.won, `${level.id} 未通关（${result.reason}, loops=${result.loopsUsed}）`).toBe(true);
      expect(result.loopsUsed, `${level.id} 用了 ${result.loopsUsed} 轮，超出 maxEchoes+1`).toBeLessThanOrEqual(
        level.maxEchoes + 1,
      );
    });
  }
});
