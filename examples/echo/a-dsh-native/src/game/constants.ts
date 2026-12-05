/**
 * ECHO — tuning constants shared by simulation and engine.
 * Renderer keeps its own visual constants.
 */

/** logical arena size; the renderer letterboxes this into the canvas */
export const ARENA_W = 960;
export const ARENA_H = 600;

export const TICK_HZ = 60;
export const TICK_DT = 1 / TICK_HZ;

/** never integrate more than this much real time in one frame (tab return) */
export const MAX_FRAME_DELTA = 0.1;
/** hard cap on fixed steps per frame; keeps slow frames from snowballing */
export const MAX_STEPS_PER_FRAME = 5;

export const PLAYER_RADIUS = 11;
export const PLAYER_MAX_SPEED = 205;
/** exponential velocity approach rate, 1/s */
export const PLAYER_ACCEL = 16;
/** exponential damping when no input, 1/s */
export const PLAYER_FRICTION = 13;

export const DASH_TICKS = 10;
export const DASH_SPEED = 540;
export const DASH_CHARGE_PER_PHASE = 1;
/** dash presses are buffered this many ticks */
export const DASH_BUFFER_TICKS = 8;

export const SHARD_RADIUS = 9;
export const SHARD_PICKUP_RADIUS = 22;

/** extra grace px allowed before a sentinel catches the player */
export const SENTINEL_CATCH_PAD = 2;
/** sentinel re-evaluates targets every N ticks */
export const SENTINEL_RETARGET_TICKS = 24;
/** a sentinel only switches target when the new one is clearly closer */
export const SENTINEL_SWITCH_MARGIN = 42;

/** HUD is pushed to React at most this often (seconds) */
export const HUD_INTERVAL = 0.08;

/** hitstop durations, ms */
export const HITSTOP = {
  shard: 45,
  plate: 22,
  door: 40,
  dash: 16,
  phase: 95,
  desync: 150,
  clear: 150,
  denied: 0,
} as const;
