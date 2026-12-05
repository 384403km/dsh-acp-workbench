import { useRef } from 'react';
import type { HudSnapshot } from '../game/types';
import { pad2 } from './format';

interface HudProps {
  hud: HudSnapshot;
  onToggleMute: () => void;
}

/**
 * The HUD never owns game state: it receives a low-frequency snapshot and
 * renders text/geometry only. The loop countdown bar uses a per-loop cap learned
 * from the snapshot stream (the HUD contract carries seconds-left but not the
 * loop length), so the fill starts full and drains monotonically.
 */
function useLoopFraction(hud: HudSnapshot): number {
  const cap = useRef<{ key: string; total: number }>({ key: '', total: 0 });
  const key = `${hud.levelIndex}:${hud.phase}`;

  if (cap.current.key !== key) {
    cap.current = { key, total: hud.phaseSecondsLeft };
  } else if (hud.phaseSecondsLeft > cap.current.total) {
    cap.current.total = hud.phaseSecondsLeft;
  }

  if (cap.current.total <= 0.05) return 0;
  const fraction = hud.phaseSecondsLeft / cap.current.total;
  return fraction > 1 ? 1 : fraction < 0 ? 0 : fraction;
}

export function Hud({ hud, onToggleMute }: HudProps) {
  const fraction = useLoopFraction(hud);
  const warning = hud.phaseSecondsLeft > 0 && hud.phaseSecondsLeft <= 2;
  const loops = Array.from({ length: hud.phases }, (_, index) => {
    const state = index < hud.phase ? 'used' : index === hud.phase ? 'current' : 'remaining';
    return <span key={`loop-${index}`} className={`loop-dot loop-dot--${state}`} />;
  });

  return (
    <div className="hud">
      <div className="hud-left">
        <div className="hud-loop">
          <span className="hud-loop__label">LOOP</span>
          <span className="hud-loop__value">
            {pad2(hud.phase + 1)}
            <span className="hud-loop__total"> / {pad2(hud.phases)}</span>
          </span>
        </div>
        <div className="hud-level">
          <span className="hud-level__name">{hud.levelName}</span>
          <span className="hud-level__tagline">{hud.levelTagline}</span>
        </div>
        <p className="hud-echo">
          ECHOES <b>{pad2(hud.loopsUsed)}</b>
        </p>
      </div>

      <div className="hud-right">
        <div className="hud-right__main">
          <div className="hud-budget">
            <span className="hud-budget__label">LOOP BUDGET</span>
            <div
              className="loop-dots"
              role="img"
              aria-label={`循环预算 ${hud.phases} 段，当前第 ${hud.phase + 1} 段，剩余 ${Math.max(
                0,
                hud.phases - hud.phase - 1,
              )} 段`}
            >
              {loops}
            </div>
          </div>
          <div className="hud-timer" data-warn={warning ? 'true' : 'false'}>
            <div className="hud-timer__read">
              <span className="hud-timer__num">{hud.phaseSecondsLeft.toFixed(1)}</span>
              <span className="hud-timer__unit">SEC</span>
            </div>
            <div className="loop-bar" aria-hidden="true">
              <span className="loop-bar__fill" style={{ transform: `scaleX(${fraction.toFixed(3)})` }} />
            </div>
          </div>
        </div>
        <button
          type="button"
          className="mute"
          data-muted={hud.muted ? 'true' : 'false'}
          onClick={onToggleMute}
          aria-label={hud.muted ? '取消静音' : '静音'}
          aria-pressed={hud.muted}
        >
          <span className="mute__icon" aria-hidden="true">
            <i className="mute__box" />
            <i className="mute__cone" />
            <i className="mute__wave mute__wave--1" />
            <i className="mute__wave mute__wave--2" />
            <i className="mute__slash" />
          </span>
          <span className="mute__label">MUTE</span>
          <span className="mute__state">{hud.muted ? 'ON' : 'OFF'}</span>
        </button>
      </div>

      <div className="hud-shards">
        <div className="hud-chips">
          {hud.exitReady ? <span className="chip chip--ready">EXIT READY</span> : null}
          {hud.doorOpen ? <span className="chip chip--gate">GATE OPEN</span> : null}
        </div>
        <span className="hud-shards__label">SHARDS</span>
        <div className="hud-shards__row">
          <div
            className="hud-shards__pips"
            role="img"
            aria-label={`碎片 ${hud.shardsCollected} / ${hud.shardsTotal}`}
          >
            {Array.from({ length: hud.shardsTotal }, (_, index) => (
              <span key={`shard-${index}`} className={`shard${index < hud.shardsCollected ? ' shard--on' : ''}`} />
            ))}
          </div>
          <span className="hud-shards__count">
            <b>{hud.shardsCollected}</b> / {hud.shardsTotal}
          </span>
        </div>
      </div>

      <p className="hud-hint" key={`hint-${hud.levelIndex}`}>
        {hud.levelHint}
      </p>

      <div className="hud-telemetry" aria-hidden="true">
        <span>
          FPS <b>{Math.round(hud.fps)}</b>
        </span>
        <span>
          LEVEL <b>{pad2(hud.levelIndex + 1)}</b> / {pad2(hud.levelCount)}
        </span>
      </div>
    </div>
  );
}
