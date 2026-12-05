import { describe, expect, it } from 'vitest';
import { INPUT } from '../src/game/constants';
import { stepWorld } from '../src/game/sim';
import { createWorld, resetLevel } from '../src/game/world';
import { makeLevel } from './helpers';

describe('重开与切关彻底重置', () => {
  it('resetLevel 清空回声、计数、计时、机关与猎手', () => {
    const level = makeLevel({
      plates: [{ x: 400, y: 300 }],
      gates: [{ x: 600, y: 240, w: 26, h: 160, plateIndexes: [0] }],
      hunters: [
        {
          path: [
            { x: 300, y: 120 },
            { x: 300, y: 480 },
          ],
        },
      ],
      maxEchoes: 3,
    });
    const world = createWorld(level, 0);
    resetLevel(world);

    world.player.x = 400;
    world.player.y = 300;
    for (let i = 0; i < 30; i += 1) stepWorld(world, 0);
    stepWorld(world, INPUT.COMMIT);
    expect(world.echoes.length).toBe(1);
    expect(world.loopsUsed).toBe(1);

    resetLevel(world);

    expect(world.echoes.length).toBe(0);
    expect(world.echoesSpawnedTotal).toBe(0);
    expect(world.loopsUsed).toBe(0);
    expect(world.loopFrame).toBe(0);
    expect(world.recording.length).toBe(0);
    expect(world.failed).toBe(false);
    expect(world.time).toBe(0);
    expect(world.plates.every((plate) => !plate.pressed)).toBe(true);
    expect(world.gates.every((gate) => !gate.open)).toBe(true);
    expect(world.beams.every((beam) => !beam.shadowed && !beam.hitsLive)).toBe(true);
    expect(world.player.x).toBe(level.spawn.x);
    expect(world.player.y).toBe(level.spawn.y);
    expect(world.prev.echoes.length).toBe(0);
    const hunter = world.hunters[0];
    const pathStart = level.hunters[0]?.path[0];
    expect(hunter?.x).toBe(pathStart?.x);
    expect(hunter?.y).toBe(pathStart?.y);
    expect(hunter?.mode).toBe('patrol');
    expect(hunter?.alert).toBe(0);
  });

  it('新一轮开始时上一轮记录不会串到下一轮', () => {
    const level = makeLevel({ maxEchoes: 3, gates: [] });
    const world = createWorld(level, 0);
    resetLevel(world);

    for (let i = 0; i < 50; i += 1) stepWorld(world, INPUT.RIGHT);
    stepWorld(world, INPUT.COMMIT);
    expect(world.recording.length).toBe(0);
    expect(world.echoes[0]?.frames.length).toBe(50);

    for (let i = 0; i < 25; i += 1) stepWorld(world, INPUT.LEFT);
    expect(world.recording.length).toBe(25);
    expect(world.echoes.length).toBe(1);
  });

  it('回声额度用尽后标记失败', () => {
    const level = makeLevel({ maxEchoes: 1 });
    const world = createWorld(level, 0);
    resetLevel(world);
    stepWorld(world, INPUT.COMMIT);
    expect(world.echoes.length).toBe(1);
    expect(world.failed).toBe(false);
    stepWorld(world, INPUT.COMMIT);
    expect(world.failed).toBe(true);
  });
});
