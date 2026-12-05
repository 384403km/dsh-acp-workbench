import { INPUT } from '../src/game/constants';
import { stepWorld } from '../src/game/sim';
import type { LevelDef, Vec2 } from '../src/game/types';
import { createWorld, resetLevel } from '../src/game/world';

export interface Plan {
  /** 每一轮要依次走到的点；走到最后一个点即按 Space 封存本轮 */
  rounds: Vec2[][];
}

export type Action =
  | { kind: 'move'; x: number; y: number; tolerance?: number }
  | { kind: 'wait'; ms: number }
  | { kind: 'commit' };

export interface ScriptResult extends PlanResult {
  roundLogs: { round: number; steps: number; ended: string; echoes: number }[];
}

/**
 * 带"等待/提交"的确定性脚本：每一轮按动作序列执行。
 * 用来证明依赖"等回声落地"的关卡真的可解。
 */
export function playScript(level: LevelDef, rounds: Action[][]): ScriptResult {
  const world = createWorld(level, 0);
  resetLevel(world);
  const stepLimit = 120 * 20 * (rounds.length + 2);
  let steps = 0;
  const roundLogs: ScriptResult['roundLogs'] = [];

  for (let r = 0; r < rounds.length; r += 1) {
    const actions = rounds[r] ?? [];
    const loopsBefore = world.loopsUsed;
    let actionIndex = 0;
    let waitLeft = 0;
    let guard = 0;
    const roundStart = steps;

    while (guard < stepLimit && !world.won && !world.failed && world.loopsUsed === loopsBefore) {
      const action = actions[actionIndex];
      let bits = 0;

      if (!action) {
        break;
      }

      if (action.kind === 'wait') {
        if (waitLeft <= 0) waitLeft = Math.round((action.ms / 1000) / (1 / 120));
        waitLeft -= 1;
        if (waitLeft <= 0) actionIndex += 1;
      } else if (action.kind === 'commit') {
        bits = INPUT.COMMIT;
        actionIndex += 1;
      } else {
        const dx = action.x - world.player.x;
        const dy = action.y - world.player.y;
        const tolerance = action.tolerance ?? 11;
        if (Math.hypot(dx, dy) < tolerance) {
          actionIndex += 1;
        } else {
          if (dx > 2) bits |= INPUT.RIGHT;
          else if (dx < -2) bits |= INPUT.LEFT;
          if (dy > 2) bits |= INPUT.DOWN;
          else if (dy < -2) bits |= INPUT.UP;
        }
      }

      stepWorld(world, bits);
      guard += 1;
      steps += 1;
    }

    if (world.won || world.failed) break;
    roundLogs.push({
      round: r + 1,
      steps: steps - roundStart,
      ended: 'loop-end',
      echoes: world.echoes.length,
    });
  }

  const reason = world.won
    ? 'won'
    : world.failed
      ? 'out-of-echoes'
      : 'script-exhausted';

  return {
    won: world.won,
    failed: world.failed,
    loopsUsed: world.loopsUsed,
    echoes: world.echoes.length,
    steps,
    reason,
    roundLogs,
  };
}

export interface PlanResult {
  won: boolean;
  failed: boolean;
  loopsUsed: number;
  echoes: number;
  steps: number;
  reason: string;
}

/**
 * 确定性"自动驾驶"：把每一轮当成一串路点，走到路点就换下一个，
 * 走到最后一个路点按 Space 结束本轮。用来证明关卡真的可解。
 */
export function playPlan(level: LevelDef, plan: Plan): PlanResult {
  const world = createWorld(level, 0);
  resetLevel(world);
  const stepLimit = 120 * 12 * (plan.rounds.length + 2);
  let steps = 0;
  let round = 0;

  while (steps < stepLimit && !world.won && !world.failed && round < plan.rounds.length) {
    const points = plan.rounds[round] ?? [];
    let waypoint = 0;
    const loopsBefore = world.loopsUsed;
    let guard = 0;

    while (guard < stepLimit && !world.won && !world.failed && world.loopsUsed === loopsBefore) {
      const target = points[Math.min(waypoint, points.length - 1)] ?? level.spawn;
      const dx = target.x - world.player.x;
      const dy = target.y - world.player.y;
      const dist = Math.hypot(dx, dy);

      let bits = 0;
      if (dist < 11) {
        if (waypoint >= points.length - 1) {
          bits = INPUT.COMMIT;
        } else {
          waypoint += 1;
        }
      }
      if (bits === 0 && dist >= 11) {
        if (dx > 2) bits |= INPUT.RIGHT;
        else if (dx < -2) bits |= INPUT.LEFT;
        if (dy > 2) bits |= INPUT.DOWN;
        else if (dy < -2) bits |= INPUT.UP;
      }

      stepWorld(world, bits);
      guard += 1;
      steps += 1;
    }
    round += 1;
  }

  const reason = world.won
    ? 'won'
    : world.failed
      ? 'out-of-echoes'
      : round >= plan.rounds.length
        ? 'plan-exhausted'
        : 'step-limit';

  return {
    won: world.won,
    failed: world.failed,
    loopsUsed: world.loopsUsed,
    echoes: world.echoes.length,
    steps,
    reason,
  };
}
