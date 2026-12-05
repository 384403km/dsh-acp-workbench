/**
 * ECHO / 回声 —— 全局常量
 * 逻辑单位固定为 960×600，渲染层按容器等比缩放。
 */

export const WORLD_W = 960;
export const WORLD_H = 600;

/** 固定时间步长（120Hz）。所有规则判定只在这个步长上跑。 */
export const FIXED_DT = 1 / 120;

/** rAF 回到前台时单帧 delta 上限，防止瞬移穿墙。 */
export const MAX_FRAME_MS = 250;

/**
 * 物理（单位/秒）
 * 手感目标：约 0.12s 到位、0.18s 刹车，转向带一点惯性。
 */
export const PLAYER_RADIUS = 9;
export const PLAYER_ACCEL = 1800;
export const PLAYER_MAX_SPEED = 258;
export const PLAYER_FRICTION = 12;

export const ECHO_RADIUS = 9;
export const HUNTER_RADIUS = 12;
export const HUNTER_PATROL_SPEED = 92;
export const HUNTER_CHASE_SPEED = 152;
export const HUNTER_VISION = 186;
export const HUNTER_GIVE_UP = 1.15;
export const HUNTER_ALERT_TIME = 0.55;

export const PLATE_RADIUS = 25;
export const BEAM_THICKNESS = 6;
export const EXIT_RADIUS = 22;

/** 输入位 */
export const INPUT = {
  RIGHT: 1,
  LEFT: 2,
  DOWN: 4,
  UP: 8,
  COMMIT: 16,
} as const;

export const HUD_THROTTLE_MS = 90;
