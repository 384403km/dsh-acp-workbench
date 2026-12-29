import { describe, expect, it } from 'vitest';
import { ECHO_RADIUS, INPUT } from '../src/game/constants';
import { stepWorld } from '../src/game/sim';
import { createWorld, resetLevel } from '../src/game/world';
import { makeLevel } from './helpers';

describe('模拟规则', () => {
  it('机关被踩下后门会打开，离开则关闭', () => {
    const level = makeLevel({
      plates: [{ x: 400, y: 300 }],
      gates: [{ x: 600, y: 240, w: 26, h: 160, plateIndexes: [0] }],
    });
    const world = createWorld(level, 0);
    resetLevel(world);

    world.player.x = 400;
    world.player.y = 300;
    stepWorld(world, 0);
    expect(world.plates[0]?.pressed).toBe(true);
    expect(world.gates[0]?.open).toBe(true);

    world.player.x = 120;
    stepWorld(world, 0);
    expect(world.plates[0]?.pressed).toBe(false);
    expect(world.gates[0]?.open).toBe(false);
  });

  it('激光命中真人即死亡并封存一段回声', () => {
    const level = makeLevel({
      beams: [{ x1: 300, y1: 100, x2: 300, y2: 500 }],
    });
    const world = createWorld(level, 0);
    resetLevel(world);
    world.player.x = 300;
    world.player.y = 300;
    stepWorld(world, 0);
    expect(world.echoes.length).toBe(1);
    expect(world.loopsUsed).toBe(1);
    expect(world.events.filter(event => event.name === 'death')).toHaveLength(1);
    expect(world.player.x).toBeCloseTo(level.spawn.x, 5);
  });

  it('回声身体能遮断激光，让真人通过', () => {
    const level = makeLevel({
      beams: [{ x1: 300, y1: 100, x2: 300, y2: 500 }],
    });
    const world = createWorld(level, 0);
    resetLevel(world);
    world.echoes.push({
      id: 0,
      levelIndex: 0,
      frames: [],
      cursor: 0,
      hue: 200,
      body: { x: 300, y: 320, vx: 0, vy: 0 },
      settled: true,
    });
    world.player.x = 300;
    world.player.y = 300;
    stepWorld(world, 0);
    expect(world.beams[0]?.shadowed).toBe(true);
    expect(world.echoes.length).toBe(1);
    expect(world.loopsUsed).toBe(0);
  });

  it('猎手在视野内会追击，接触真人即击杀', () => {
    const level = makeLevel({
      hunters: [
        {
          path: [
            { x: 300, y: 300 },
            { x: 300, y: 480 },
          ],
        },
      ],
    });
    const world = createWorld(level, 0);
    resetLevel(world);
    world.player.x = 350;
    world.player.y = 300;

    let sawChase = false;
    let died = false;
    for (let i = 0; i < 120 && !died; i += 1) {
      stepWorld(world, 0);
      if (world.hunters[0]?.mode === 'chase') sawChase = true;
      if (world.loopsUsed > 0) died = true;
    }
    expect(sawChase).toBe(true);
    expect(died).toBe(true);
    expect(world.events.filter(event => event.name === 'death')).toHaveLength(1);
  });

  it('墙对真人是实心的（不会穿墙）', () => {
    const level = makeLevel({
      walls: [{ x: 620, y: 40, w: 26, h: 520 }],
    });
    const world = createWorld(level, 0);
    resetLevel(world);
    world.player.x = 600;
    world.player.y = 300;
    for (let i = 0; i < 90; i += 1) stepWorld(world, INPUT.RIGHT);
    expect(world.player.x).toBeLessThan(620);
  });

  it('回声半径与真人一致，回声也能压住机关', () => {
    const level = makeLevel({ plates: [{ x: 420, y: 300 }] });
    const world = createWorld(level, 0);
    resetLevel(world);
    world.echoes.push({
      id: 0,
      levelIndex: 0,
      frames: [],
      cursor: 0,
      hue: 220,
      body: { x: 420, y: 300, vx: 0, vy: 0 },
      settled: true,
    });
    stepWorld(world, 0);
    expect(world.plates[0]?.pressed).toBe(true);
    expect(ECHO_RADIUS).toBe(9);
  });
});
