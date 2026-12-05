import type { HudSnapshot } from '../game/types';
import { formatClock, pad2 } from './format';

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="stat">
      <span className="stat__label">{label}</span>
      <span className="stat__value">{value}</span>
    </div>
  );
}

interface ClearOverlayProps {
  hud: HudSnapshot;
  cumulativeLoops: number;
  onNext: () => void;
}

/** Level cleared. Stays up until Enter / click, including on the last level. */
export function ClearOverlay({ hud, cumulativeLoops, onNext }: ClearOverlayProps) {
  const last = hud.levelIndex >= hud.levelCount - 1;
  return (
    <div className="screen screen--clear">
      <section className="panel panel--clear" aria-label="关卡通过">
        <p className="panel__kicker">{last ? 'FINAL SIGNAL' : 'LEVEL CLEAR'}</p>
        <h2 className="verdict verdict--clear">SIGNAL FOUND</h2>
        <div className="panel__stats panel__stats--clear">
          <Stat label="本轮消耗" value={`LOOP ${pad2(hud.loopsUsed)}`} />
          <span className="stat__split" aria-hidden="true" />
          <Stat label="累计" value={pad2(cumulativeLoops)} />
        </div>
        <button type="button" className="cta cta--next" onClick={onNext} aria-label="继续下一关">
          <span className="cta__key">ENTER</span>
          <span className="cta__sep" aria-hidden="true">
            /
          </span>
          <span className="cta__label">继续</span>
        </button>
        <p className="panel__note">
          {last ? '最后一关 · 继续进入终局' : `下一关 / LEVEL ${pad2(hud.levelIndex + 2)}`}
        </p>
      </section>
    </div>
  );
}

interface FailedOverlayProps {
  hud: HudSnapshot;
  onRestart: () => void;
}

/** Run failed: DESYNC (caught) or SILENCE (loops exhausted). */
export function FailedOverlay({ hud, onRestart }: FailedOverlayProps) {
  const desync = hud.failReason !== 'timeout';
  return (
    <div className="screen screen--failed">
      <section className="panel panel--failed" aria-label="循环中断">
        <p className="panel__kicker">{desync ? 'SENTINEL CONTACT' : 'LOOP EXHAUSTED'}</p>
        <h2 className="verdict verdict--failed">{desync ? 'DESYNC' : 'SILENCE'}</h2>
        <p className="panel__reason">{desync ? '被追猎者抓住了' : '循环耗尽'}</p>
        <p className="panel__detail">
          {desync
            ? '信号在追猎者的注视下断裂——回声没能接住你。'
            : '所有循环已经用尽，没有下一段回声可以重演。'}
        </p>
        <div className="panel__stats panel__stats--failed">
          <Stat label="本轮 LOOP" value={`${pad2(hud.phase + 1)} / ${pad2(hud.phases)}`} />
          <span className="stat__split" aria-hidden="true" />
          <Stat label="DESYNC" value={pad2(hud.deaths)} />
        </div>
        <button type="button" className="cta cta--retry" onClick={onRestart} aria-label="重试当前关卡">
          <span className="cta__key">R</span>
          <span className="cta__sep" aria-hidden="true">
            /
          </span>
          <span className="cta__label">点击 重试</span>
        </button>
      </section>
    </div>
  );
}

interface GameClearOverlayProps {
  hud: HudSnapshot;
  totalLoops: number;
  totalDesyncs: number;
  onRestart: () => void;
}

/** Whole run cleared: totals and a re-run prompt. */
export function GameClearOverlay({ hud, totalLoops, totalDesyncs, onRestart }: GameClearOverlayProps) {
  return (
    <div className="screen screen--gameclear">
      <section className="panel panel--final" aria-label="全部通关">
        <p className="panel__kicker">ALL ECHOES RESOLVED</p>
        <h2 className="verdict verdict--final">RUN COMPLETE</h2>
        <p className="panel__detail">
          全部 {hud.levelCount} 关的回声已经归位，信号完整，静默收束。
        </p>
        <div className="panel__stats panel__stats--final">
          <Stat label="TOTAL LOOPS" value={pad2(totalLoops)} />
          <Stat label="TIME" value={formatClock(hud.runSeconds)} />
          <Stat label="DESYNCS" value={pad2(totalDesyncs)} />
        </div>
        <button type="button" className="cta cta--again" onClick={onRestart} aria-label="重新开始游戏">
          <span className="cta__key">ENTER</span>
          <span className="cta__sep" aria-hidden="true">
            /
          </span>
          <span className="cta__label">点击 再来一次</span>
        </button>
        <p className="panel__note">ECHO // A-SIDE</p>
      </section>
    </div>
  );
}
