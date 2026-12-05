/**
 * Design-critical test: every hand-designed level must be provably solvable by
 * a deterministic input script. The harness is a tiny waypoint autopilot; it
 * feeds only InputSnapshot values into the real simulation, exactly like a
 * player would.
 */

import { describe, expect, it } from 'vitest';
import { LEVELS } from '../src/game/levels';
import { createWorld, stepWorld } from '../src/game/sim/world';
import type { GameEvent, LevelDef, Vec2 } from '../src/game/types';

interface PhaseScript {
  waypoints: Vec2[];
  /** dash once at the start of this phase (toward the first waypoint) */
  dashAtStart?: boolean;
}

type Script = PhaseScript[];

interface RunResult {
  kind: string;
  failReason: string | null;
  phase: number;
  elapsedTicks: number;
  trace: string[];
  events: GameEvent[];
}

function runScript(level: LevelDef, script: Script): RunResult {
  const world = createWorld(level);
  const trace: string[] = [];
  const events: GameEvent[] = [];
  let waypointIndex = 0;
  let scriptedPhase = -1;
  let dashPending = false;

  const guard = level.phases * 12_000;
  for (let i = 0; i < guard && world.kind === 'play'; i += 1) {
    if (world.phase !== scriptedPhase) {
      scriptedPhase = world.phase;
      waypointIndex = 0;
      dashPending = script[world.phase]?.dashAtStart === true;
    }
    const phaseScript = script[world.phase];
    const waypoint = phaseScript?.waypoints[waypointIndex];

    let inputX = 0;
    let inputY = 0;
    let dash = false;
    if (waypoint) {
      const dx = waypoint.x - world.player.pos.x;
      const dy = waypoint.y - world.player.pos.y;
      const distance = Math.hypot(dx, dy);
      if (distance < 8) {
        waypointIndex += 1;
      } else {
        const magnitude = distance < 46 ? Math.max(0.32, distance / 46) : 1;
        inputX = (dx / distance) * magnitude;
        inputY = (dy / distance) * magnitude;
      }
    }
    if (dashPending) {
      dash = true;
      dashPending = false;
    }

    const stepEvents = stepWorld(world, { x: inputX, y: inputY, dash });
    for (let e = 0; e < stepEvents.length; e += 1) {
      const event = stepEvents[e];
      if (event) events.push(event);
    }

    if (world.elapsedTicks % 60 === 0) {
      trace.push(
        `t=${world.elapsedTicks} loop=${world.phase} pos=(${world.player.pos.x.toFixed(0)},${world.player.pos.y.toFixed(0)})`,
      );
    }
  }

  return {
    kind: world.kind,
    failReason: world.failReason,
    phase: world.phase,
    elapsedTicks: world.elapsedTicks,
    trace,
    events,
  };
}

function summarize(result: RunResult): string {
  return [
    `kind=${result.kind} fail=${result.failReason ?? '-'} loop=${result.phase} ticks=${result.elapsedTicks}`,
    ...result.events
      .filter((event) => event.type === 'phaseEnd' || event.type === 'runFailed' || event.type === 'levelClear')
      .map((event) => JSON.stringify(event)),
    ...result.trace,
  ].join('\n');
}

const SCRIPTS: Record<string, Script> = {
  'FIRST ECHO': [
    { waypoints: [{ x: 328, y: 168 }] },
    { waypoints: [{ x: 560, y: 470 }, { x: 770, y: 340 }, { x: 895, y: 320 }] },
  ],
  DECOY: [
    { waypoints: [{ x: 520, y: 300 }] },
    { waypoints: [{ x: 620, y: 110 }] },
    { waypoints: [{ x: 620, y: 490 }, { x: 875, y: 300 }] },
  ],
  CHORUS: [
    { waypoints: [{ x: 500, y: 140 }, { x: 248, y: 138 }] },
    { waypoints: [{ x: 500, y: 460 }, { x: 248, y: 458 }] },
    { waypoints: [{ x: 770, y: 300 }, { x: 895, y: 300 }] },
  ],
  'LAST LIGHT': [
    { waypoints: [{ x: 300, y: 180 }, { x: 228, y: 138 }] },
    { waypoints: [{ x: 300, y: 420 }, { x: 228, y: 458 }] },
    { waypoints: [{ x: 520, y: 300 }] },
    { waypoints: [{ x: 300, y: 500 }, { x: 650, y: 500 }, { x: 790, y: 300 }, { x: 900, y: 300 }] },
  ],
};

describe('hand-designed levels are solvable', () => {
  for (const level of LEVELS) {
    it(`${level.name} can be cleared with a deterministic input script`, () => {
      const script = SCRIPTS[level.name];
      expect(script, `no solution script registered for ${level.name}`).toBeTruthy();
      const result = runScript(level, script ?? []);
      expect(result.kind, summarize(result)).toBe('clear');
    });
  }
});
