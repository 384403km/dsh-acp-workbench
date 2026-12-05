import type { LevelDef } from '../src/game/types';

export function makeLevel(overrides: Partial<LevelDef> = {}): LevelDef {
  return {
    id: 'test-level',
    name: '测试',
    subtitle: '',
    hint: '',
    spawn: { x: 100, y: 300 },
    exit: { x: 860, y: 300 },
    plates: [],
    walls: [],
    gates: [],
    beams: [],
    hunters: [],
    maxEchoes: 3,
    loopSeconds: 4.5,
    ...overrides,
  };
}
