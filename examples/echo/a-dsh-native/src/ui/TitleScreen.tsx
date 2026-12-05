interface TitleScreenProps {
  onStart: () => void;
}

/**
 * Title layer: oversized ECHO wordmark, hairline rule, Chinese subtitle and the
 * breathing start prompt. The canvas stays visible through the dark gradient.
 */
export function TitleScreen({ onStart }: TitleScreenProps) {
  return (
    <div className="screen screen--title">
      <div className="title">
        <p className="title__kicker">A-SIDE // ECHO TRANSMISSION</p>
        <h1 className="title__word">ECHO</h1>
        <div className="title__rule" aria-hidden="true" />
        <p className="title__sub">你刚刚做过的事，正在重新发生</p>
        <div className="title__cta">
          <button type="button" className="cta cta--start" onClick={onStart} aria-label="开始游戏">
            <span className="cta__key">ENTER</span>
            <span className="cta__sep" aria-hidden="true">
              /
            </span>
            <span className="cta__label">点击 开始</span>
          </button>
        </div>
        <p className="title__keys">WASD 移动 · SPACE 冲刺 · R 重开 · M 静音</p>
      </div>
      <span className="corner-tag corner-tag--tl">SIGNAL 001</span>
      <span className="corner-tag corner-tag--bl">ECHO // A-SIDE</span>
      <span className="corner-tag corner-tag--br">SONAR CALIBRATED</span>
    </div>
  );
}
