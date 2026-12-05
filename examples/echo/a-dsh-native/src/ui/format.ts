/**
 * Small display helpers for the React shell. No game state lives here.
 */

/** 1 -> "01" (clamped, integer, non-finite safe). */
export function pad2(value: number): string {
  const n = Number.isFinite(value) ? Math.max(0, Math.round(value)) : 0;
  return n < 10 ? `0${n}` : String(n);
}

/** Seconds -> "mm:ss". */
export function formatClock(seconds: number): string {
  const total = Number.isFinite(seconds) ? Math.max(0, Math.floor(seconds)) : 0;
  const minutes = Math.floor(total / 60);
  const rest = total % 60;
  return `${String(minutes).padStart(2, '0')}:${String(rest).padStart(2, '0')}`;
}
