/**
 * Keyboard input collector. Holds only a key set; the simulation samples it
 * once per fixed tick so input is always aligned to the simulation clock.
 */

import type { InputSnapshot } from './types';

export interface InputController {
  snapshot(): InputSnapshot;
  /** true if any key that matters is down (used to unlock audio) */
  anyGameKeyDown(): boolean;
  destroy(): void;
}

const PREVENT = new Set([
  'ArrowUp',
  'ArrowDown',
  'ArrowLeft',
  'ArrowRight',
  'Space',
  'ShiftLeft',
  'ShiftRight',
]);

export function createInput(): InputController {
  const keys = new Set<string>();

  const onKeyDown = (event: KeyboardEvent): void => {
    keys.add(event.code);
    if (PREVENT.has(event.code)) event.preventDefault();
  };
  const onKeyUp = (event: KeyboardEvent): void => {
    keys.delete(event.code);
  };
  const clear = (): void => {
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
    const dash = keys.has('Space') || keys.has('ShiftLeft') || keys.has('ShiftRight');
    return { x, y, dash };
  };

  const anyGameKeyDown = (): boolean => keys.size > 0;

  const destroy = (): void => {
    window.removeEventListener('keydown', onKeyDown);
    window.removeEventListener('keyup', onKeyUp);
    window.removeEventListener('blur', clear);
    keys.clear();
  };

  return { snapshot, anyGameKeyDown, destroy };
}
