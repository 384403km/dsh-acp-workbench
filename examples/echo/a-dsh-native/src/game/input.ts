/**
 * Movement is sampled once per fixed tick. Latch quick dash taps as well:
 * a press and release can both occur between ticks or during hitstop.
 */

import type { InputSnapshot } from './types';

export interface InputController {
  snapshot(): InputSnapshot;
  clear(): void;
  /** true if any key that matters is down (used to unlock audio) */
  anyGameKeyDown(): boolean;
  destroy(): void;
}

const DASH_KEYS = new Set(['Space', 'ShiftLeft', 'ShiftRight']);
const PREVENT = new Set([
  'ArrowUp',
  'ArrowDown',
  'ArrowLeft',
  'ArrowRight',
  ...DASH_KEYS,
]);

export function createInput(canDash: () => boolean): InputController {
  const keys = new Set<string>();
  let dashPending = false;

  const onKeyDown = (event: KeyboardEvent): void => {
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    if (PREVENT.has(event.code)) event.preventDefault();
    if (event.repeat) return;
    if (DASH_KEYS.has(event.code)) {
      if (!canDash()) return; // Space also advances the menus.
      dashPending = true;
    }
    keys.add(event.code);
  };
  const onKeyUp = (event: KeyboardEvent): void => {
    keys.delete(event.code);
  };
  const clear = (): void => {
    dashPending = false;
    keys.clear();
  };

  window.addEventListener('keydown', onKeyDown);
  window.addEventListener('keyup', onKeyUp);
  window.addEventListener('blur', clear);

  const snapshot = (): InputSnapshot => {
    let x = 0;
    let y = 0;
    if (keys.has('KeyA') || keys.has('ArrowLeft')) x -= 1;
    if (keys.has('KeyD') || keys.has('ArrowRight')) x += 1;
    if (keys.has('KeyW') || keys.has('ArrowUp')) y -= 1;
    if (keys.has('KeyS') || keys.has('ArrowDown')) y += 1;
    const dash = dashPending || keys.has('Space') || keys.has('ShiftLeft') || keys.has('ShiftRight');
    dashPending = false;
    return { x, y, dash };
  };

  const anyGameKeyDown = (): boolean => keys.size > 0;

  const destroy = (): void => {
    window.removeEventListener('keydown', onKeyDown);
    window.removeEventListener('keyup', onKeyUp);
    window.removeEventListener('blur', clear);
    clear();
  };

  return { snapshot, clear, anyGameKeyDown, destroy };
}
