import type { LevelDef } from '../types';
import { LEVELS_1TO2 } from './levels-1to2';
import { LEVELS_3TO5 } from './levels-3to5';

export const LEVELS: LevelDef[] = [...LEVELS_1TO2, ...LEVELS_3TO5];
