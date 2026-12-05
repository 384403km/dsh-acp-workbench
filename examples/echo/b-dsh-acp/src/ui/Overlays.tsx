/**
 * 覆盖层：标题 / 关卡结算 / 关卡失败 / 全通结算。
 *
 * 进出过渡全部是纯 CSS 不透明度 + 几像素位移（150–170ms），离开时旧层短暂保留再卸载，
 * 不做任何需要逐帧计算的动画。
 */
import { useEffect, useRef, useState } from 'react';
import type { JSX } from 'react';
import type { HudSnapshot, Phase } from '../game/types';

export interface EngineActions {
  start: () => void;
  restartLevel: () => void;
  nextLevel: () => void;
  retryRun: () => void;
}

interface OverlaysProps {
  hud: HudSnapshot;
  actions: EngineActions;
}

type OverlayPhase = 'title' | 'levelClear' | 'levelFail' | 'runClear';

interface OverlayView {
  phase: OverlayPhase;
  leaving: boolean;
}

/** 与 .overlay[data-leaving='true'] 的 CSS 时长对齐 */
const EXIT_MS = 150;

interface ActionButtonProps {
  keyHint: string;
  label: string;
  onClick: () => void;
}

function ActionButton({ keyHint, label, onClick }: ActionButtonProps): JSX.Element {
  return (
    <button
      type="button"
      className="cta"
      tabIndex={-1}
      // 不让按钮拿到焦点：Space/Enter 归引擎处理，避免一次按键触发两次
      onPointerDown={(event) => event.preventDefault()}
      onClick={onClick}
    >
      <kbd className="kbd">{keyHint}</kbd>
      <span>{label}</span>
    </button>
  );
}

function useOverlayView(phase: Phase): OverlayView | null {
  const target: OverlayPhase | null = phase === 'playing' ? null : phase;
  const [view, setView] = useState<OverlayView | null>(() => (target ? { phase: target, leaving: false } : null));
  const timer = useRef<number | null>(null);

  useEffect(() => {
    if (timer.current !== null) {
      window.clearTimeout(timer.current);
      timer.current = null;
    }
    if (target !== null) {
      setView({ phase: target, leaving: false });
      return;
    }
    // 离开 playing 时让旧层淡出 EXIT_MS 再卸载。
    // 注意：这段逻辑必须是幂等的——StrictMode 会重复跑一次 effect，
    // 早期版本在这里用 ref 做"只跑一次"的守卫，第二次直接 return，
    // 结果淡出定时器永远没被挂上，覆盖层卡死在屏幕上。
    setView((current) => (current === null ? null : { ...current, leaving: true }));
    timer.current = window.setTimeout(() => {
      timer.current = null;
      setView(null);
    }, EXIT_MS);
  }, [target]);

  useEffect(
    () => () => {
      if (timer.current !== null) window.clearTimeout(timer.current);
    },
    [],
  );

  return view;
}

function OverlayPanel({
  phase,
  hud,
  actions,
}: {
  phase: OverlayPhase;
  hud: HudSnapshot;
  actions: EngineActions;
}): JSX.Element {
  switch (phase) {
    case 'title':
      return (
        <>
          <h1 className="title-lockup">
            <span className="title-en">ECHO</span>
            <span className="title-sep" aria-hidden="true">
              /
            </span>
            <span className="title-zh">回声</span>
          </h1>
          <p className="title-sub">你刚刚做过的事，正在重新发生</p>
          <ActionButton keyHint="Space" label="开始" onClick={actions.start} />
          <ul className="ov-keys">
            <li>
              <kbd className="kbd">WASD</kbd>
              <kbd className="kbd">↑←↓→</kbd>
              <span>移动</span>
            </li>
            <li>
              <kbd className="kbd">Space</kbd>
              <span>结束本轮</span>
            </li>
            <li>
              <kbd className="kbd">R</kbd>
              <span>重开本关</span>
            </li>
          </ul>
        </>
      );

    case 'levelClear':
      return (
        <>
          <p className="ov-kicker">关卡完成</p>
          <h2 className="ov-title">{hud.levelName}</h2>
          {hud.clearRank !== '' && (
            <p className="rank" aria-label={`评级 ${hud.clearRank}`}>
              {hud.clearRank}
            </p>
          )}
          {hud.clearDetail !== '' && <p className="ov-detail">{hud.clearDetail}</p>}
          <ActionButton keyHint="Space" label="下一关" onClick={actions.nextLevel} />
        </>
      );

    case 'levelFail':
      return (
        <>
          <p className="ov-kicker">{hud.levelName}</p>
          <h2 className="ov-title">回声用尽</h2>
          <ActionButton keyHint="R" label="重试本关" onClick={actions.restartLevel} />
        </>
      );

    case 'runClear':
      return (
        <>
          <p className="ov-kicker">全通</p>
          <h2 className="ov-title">{hud.clearTitle !== '' ? hud.clearTitle : '回声归零'}</h2>
          {hud.clearDetail !== '' ? (
            <p className="ov-detail">{hud.clearDetail}</p>
          ) : (
            <p className="ov-detail">
              总用时 {hud.totalTimeLabel} · 回声 {hud.totalLoops}
            </p>
          )}
          <ActionButton keyHint="R" label="再来一遍" onClick={actions.retryRun} />
        </>
      );
  }
}

export function Overlays({ hud, actions }: OverlaysProps): JSX.Element | null {
  const view = useOverlayView(hud.phase);
  if (!view) return null;

  return (
    <div className="overlay" key={view.phase} data-phase={view.phase} data-leaving={view.leaving}>
      <div className="ov-panel">
        <OverlayPanel phase={view.phase} hud={hud} actions={actions} />
      </div>
    </div>
  );
}
