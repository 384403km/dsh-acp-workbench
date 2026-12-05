import { describe, expect, it } from 'vitest';
import { INPUT } from '../src/game/constants';
import { stepWorld } from '../src/game/sim';
import { createWorld, resetLevel, resetLoop, sealEcho, type World } from '../src/game/world';
import type { EchoTrack } from '../src/game/types';
import { makeLevel } from './helpers';

function replayTrack(world: World): EchoTrack {
  const track: EchoTrack = {
    id: 99,
    levelIndex: 0,
    frames: world.recording.map((frame) => ({ bits: frame.bits })),
    cursor: 0,
    hue: 210,
    body: { x: world.level.spawn.x, y: world.level.spawn.y, vx: 0, vy: 0 },
    settled: false,
  };
  world.echoes.push(track);
  return track;
}

describe('回声精准复现', () => {
  it('同一段输入逐帧重放，坐标与录制时完全一致', () => {
    const level = makeLevel({ maxEchoes: 3 });
    const world = createWorld(level, 0);
    resetLevel(world);

    // 一段有转弯、加速、刹车的输入
    const program: number[] = [];
    for (let i = 0; i < 40; i += 1) program.push(INPUT.RIGHT);
    for (let i = 0; i < 25; i += 1) program.push(INPUT.DOWN);
    for (let i = 0; i < 20; i += 1) program.push(INPUT.LEFT | INPUT.DOWN);
    for (let i = 0; i < 18; i += 1) program.push(INPUT.UP);
    for (let i = 0; i < 12; i += 1) program.push(0);

    const recorded: { x: number; y: number }[] = [];
    for (const bits of program) {
      stepWorld(world, bits);
      recorded.push({ x: world.player.x, y: world.player.y });
    }

    expect(world.recording.length).toBe(program.length);

    const track = replayTrack(world);
    resetLoop(world);

    for (let i = 0; i < program.length; i += 1) {
      stepWorld(world, 0);
      const expected = recorded[i];
      expect(expected).toBeDefined();
      if (!expected) continue;
      expect(track.body.x).toBeCloseTo(expected.x, 9);
      expect(track.body.y).toBeCloseTo(expected.y, 9);
    }
  });

  it('回放时真人静止/反向移动都不影响回声轨迹（独立身体）', () => {
    const level = makeLevel({ maxEchoes: 2 });
    const world = createWorld(level, 0);
    resetLevel(world);
    for (let i = 0; i < 60; i += 1) stepWorld(world, INPUT.UP);
    const recorded = { x: world.player.x, y: world.player.y };
    const track = replayTrack(world);
    resetLoop(world);
    for (let i = 0; i < 60; i += 1) stepWorld(world, INPUT.DOWN);
    expect(track.body.x).toBeCloseTo(recorded.x, 9);
    expect(track.body.y).toBeCloseTo(recorded.y, 9);
  });

  it('sealEcho 生成的帧数与录制帧数一致', () => {
    const level = makeLevel();
    const world = createWorld(level, 0);
    resetLevel(world);
    for (let i = 0; i < 37; i += 1) stepWorld(world, i % 3 === 0 ? INPUT.RIGHT : 0);
    expect(world.recording.length).toBe(37);
    const track = sealEcho(world, 'commit');
    expect(track).not.toBeNull();
    expect(track?.frames.length).toBe(37);
    expect(world.echoes.length).toBe(1);
  });
});
