/**
 * ECHO / 回声 —— React 外壳
 *
 * 只做三件事：挂 canvas、把引擎快照同步进 UI、把按钮点击翻译成引擎调用。
 * 游戏循环与渲染全在引擎里跑，React 不参与任何逐帧更新。
 */
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import type { JSX } from 'react';
import { createEngine } from '../engine';
import type { Engine } from '../game/api';
import type { HudSnapshot } from '../game/types';
import { Hud } from './Hud';
import { Overlays } from './Overlays';
import type { EngineActions } from './Overlays';

/** 引擎就绪前的站位快照（避免 HUD 在首帧读空） */
const BOOT_HUD: HudSnapshot = {
  phase: 'title',
  levelIndex: 0,
  levelCount: 5,
  levelName: 'ECHO / 回声',
  levelHint: '',
  platesHeld: 0,
  platesTotal: 0,
  echoCount: 0,
  maxEchoes: 0,
  loopRemaining: 0,
  loopSeconds: 1,
  loopsUsed: 0,
  muted: false,
  runTime: 0,
  clearRank: '',
  clearTitle: '',
  clearDetail: '',
  totalLoops: 0,
  totalTimeLabel: '0.0s',
  version: '',
};

function sameHud(a: HudSnapshot, b: HudSnapshot): boolean {
  const keys = Object.keys(a) as (keyof HudSnapshot)[];
  return keys.length === Object.keys(b).length && keys.every((key) => a[key] === b[key]);
}

/**
 * 引擎的 getHud() 会顺手重算 clock（runTime / loopRemaining），并且返回的是同一个会被原地
 * 改写的对象——直接把它交给 useSyncExternalStore，React 会判「快照没变」或「同一渲染里两次
 * 结果不一致」。所以快照只在引擎通知时冻结一次，getSnapshot 只读这份冻结副本。
 */
function useHud(engine: Engine | null): HudSnapshot {
  const store = useRef<HudSnapshot>(BOOT_HUD);

  const subscribe = useCallback(
    (onChange: () => void): (() => void) => {
      if (!engine) return () => undefined;
      const pull = (): void => {
        const next = engine.getHud();
        if (!sameHud(store.current, next)) store.current = { ...next };
      };
      pull();
      onChange();
      return engine.subscribe(() => {
        pull();
        onChange();
      });
    },
    [engine],
  );

  const getSnapshot = useCallback((): HudSnapshot => store.current, []);

  return useSyncExternalStore(subscribe, getSnapshot);
}

export default function App(): JSX.Element {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [engine, setEngine] = useState<Engine | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const created = createEngine(canvas);
    setEngine(created);
    return () => {
      setEngine((current) => (current === created ? null : current));
      created.destroy();
    };
  }, []);

  const hud = useHud(engine);

  const actions = useMemo<EngineActions>(
    () => ({
      start: () => engine?.start(),
      restartLevel: () => engine?.restartLevel(),
      nextLevel: () => engine?.nextLevel(),
      retryRun: () => engine?.retryRun(),
    }),
    [engine],
  );

  const toggleMute = useCallback((): void => {
    engine?.toggleMute();
  }, [engine]);

  return (
    <div className="echo-stage" data-phase={hud.phase}>
      <canvas ref={canvasRef} className="echo-canvas" role="img" aria-label="ECHO / 回声 游戏画面" />
      <Hud hud={hud} onToggleMute={toggleMute} />
      <Overlays hud={hud} actions={actions} />
    </div>
  );
}
