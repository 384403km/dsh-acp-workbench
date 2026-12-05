/**
 * Fixed-timestep accumulator with a hard delta clamp.
 * Extracted so the "tab return must not teleport" rule is unit-testable.
 */

import { MAX_FRAME_DELTA, MAX_STEPS_PER_FRAME, TICK_DT } from './constants';

export interface StepBatch {
  /** remaining accumulator, always < TICK_DT */
  accumulator: number;
  /** fixed steps to run this frame (0..MAX_STEPS_PER_FRAME) */
  steps: number;
  /** interpolation alpha in [0, 1) */
  alpha: number;
}

export function advance(accumulator: number, deltaSeconds: number): StepBatch {
  const delta = Math.min(Math.max(deltaSeconds, 0), MAX_FRAME_DELTA);
  let acc = Math.max(accumulator, 0) + delta;
  let steps = 0;
  while (acc >= TICK_DT && steps < MAX_STEPS_PER_FRAME) {
    acc -= TICK_DT;
    steps += 1;
  }
  // If the cap was hit, drop the backlog instead of snowballing next frame.
  if (acc >= TICK_DT) acc = TICK_DT * 0.5;
  return { accumulator: acc, steps, alpha: acc / TICK_DT };
}
