/**
 * HUD：关卡身份 / 机关 / 回声 / 本轮回声计时环 / 本局用时 / 静音。
 * 纯展示，只读 HudSnapshot；点击只回调引擎动作。整层 pointer-events: none，只有按钮恢复。
 */
import type { JSX } from 'react';
import type { HudSnapshot } from '../game/types';

interface HudProps {
  hud: HudSnapshot;
  onToggleMute: () => void;
}

interface StatProps {
  label: string;
  value: string;
}

const RING_R = 15;
const RING_C = 2 * Math.PI * RING_R;
const URGENT_RATIO = 0.28;

function clamp01(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.min(1, Math.max(0, value));
}

function Stat({ label, value }: StatProps): JSX.Element {
  return (
    <span className="stat">
      <span className="stat-label">{label}</span>
      <span className="stat-value">{value}</span>
    </span>
  );
}

export function Hud({ hud, onToggleMute }: HudProps): JSX.Element {
  const ratio = clamp01(hud.loopSeconds > 0 ? hud.loopRemaining / hud.loopSeconds : 0);
  const showStats = hud.phase === 'playing' || hud.phase === 'levelClear' || hud.phase === 'levelFail';

  return (
    <div className="hud" data-phase={hud.phase}>
      {showStats && (
        <div className="hud-top">
          <div className="hud-id">
            <span className="hud-idx">
              第 {hud.levelIndex + 1} / {hud.levelCount} 关
            </span>
            <h2 className="hud-name">{hud.levelName}</h2>
            {hud.levelHint !== '' && <p className="hud-hint">{hud.levelHint}</p>}
          </div>

          <div className="hud-stats">
            <Stat label="机关" value={`${hud.platesHeld}/${hud.platesTotal}`} />
            <span className="hud-rule" aria-hidden="true" />
            <Stat label="回声" value={`${hud.echoCount}/${hud.maxEchoes}`} />
            <span className="hud-rule" aria-hidden="true" />

            <div className="loop" data-urgent={ratio <= URGENT_RATIO}>
              <svg className="loop-ring" viewBox="0 0 38 38" width="40" height="40" aria-hidden="true" focusable="false">
                <circle className="loop-track" cx="19" cy="19" r={RING_R} />
                <circle
                  className="loop-fill"
                  cx="19"
                  cy="19"
                  r={RING_R}
                  strokeDasharray={`${(RING_C * ratio).toFixed(2)} ${RING_C.toFixed(2)}`}
                />
              </svg>
              <span className="loop-num">{hud.loopRemaining.toFixed(1)}</span>
            </div>

            <span className="hud-rule" aria-hidden="true" />
            <span className="stat hud-time">
              <span className="stat-label">用时</span>
              <span className="stat-value">{hud.runTime.toFixed(1)}</span>
            </span>
          </div>
        </div>
      )}

      <button
        type="button"
        className="mute"
        data-muted={hud.muted}
        tabIndex={-1}
        aria-label={hud.muted ? '当前静音，点击开启声音' : '当前有声，点击静音'}
        onPointerDown={(event) => event.preventDefault()}
        onClick={onToggleMute}
      >
        <kbd className="kbd mute-key">M</kbd>
        <span className="mute-label">{hud.muted ? '静音' : '有声'}</span>
        <span className="mute-dot" aria-hidden="true" />
      </button>
    </div>
  );
}
