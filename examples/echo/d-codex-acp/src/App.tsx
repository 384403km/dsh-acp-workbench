import { useEffect, useRef, useState, type CSSProperties, type PointerEvent } from 'react'
import { mountGame } from './controller'
import type { Direction, Hud } from './types'

const directionKeys: ReadonlyArray<{ direction: Direction; symbol: string; name: string }> = [
  { direction: 'up', symbol: '↑', name: '向上' },
  { direction: 'left', symbol: '←', name: '向左' },
  { direction: 'down', symbol: '↓', name: '向下' },
  { direction: 'right', symbol: '→', name: '向右' },
]

const phaseLabel: Record<Hud['phase'], string> = {
  idle: '待录制',
  recording: '录制中',
  replaying: '回放中',
  holding: '回声驻留',
}

const pad = (value: number) => String(value).padStart(2, '0')

export default function App() {
  const canvas = useRef<HTMLCanvasElement>(null)
  const controller = useRef<ReturnType<typeof mountGame> | null>(null)
  const [hud, setHud] = useState<Hud | null>(null)

  useEffect(() => {
    if (!canvas.current) return
    const game = mountGame(canvas.current, setHud)
    controller.current = game
    return () => {
      game.dispose()
      controller.current = null
    }
  }, [])

  const status = hud?.status ?? 'title'
  const playing = status === 'playing'
  const levelIndex = hud?.levelIndex ?? 0
  const levelCount = hud?.levelCount ?? 4
  const phase = hud?.phase ?? 'idle'
  const tape = hud?.tape ?? 0
  const tapeMax = hud?.tapeMax ?? 0
  const replay = phase === 'replaying' || phase === 'holding'
  const progressRatio = Math.min(1, Math.max(0, hud?.progress ?? 0))
  const progress = Math.round(100 * progressRatio)
  const displayedPulse = replay ? Math.round(progressRatio * tape) : tape
  const displayedLength = replay ? tape : tapeMax
  const muted = hud?.muted ?? false
  const echoLabel = phase === 'recording' ? '放出回声' : phase === 'idle' ? '开始录制' : '重新录制'

  const action = (method: 'start' | 'echo' | 'restart' | 'next') => {
    controller.current?.[method]()
    canvas.current?.focus({ preventScroll: true })
  }

  const press = (direction: Direction, event: PointerEvent<HTMLButtonElement>) => {
    if (event.button !== 0) return
    event.currentTarget.setPointerCapture(event.pointerId)
    controller.current?.press(direction)
  }

  return (
    <main className="shell">
      <header className="masthead">
        <div className="brand">
          <h1>ECHO <i aria-hidden="true">/</i> <span>回声</span></h1>
          {status !== 'title' && <p>你刚刚做过的事，正在重新发生</p>}
        </div>
        <button className="sound-toggle" type="button" onClick={() => controller.current?.toggleMute()} aria-pressed={muted} aria-label="静音" data-testid="mute">
          <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.55" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="M3 8h3l4-4v12l-4-4H3z" />
            {muted ? <path d="m13 8 4 4m0-4-4 4" /> : <path d="M13 7a4 4 0 0 1 0 6m2-8a7 7 0 0 1 0 10" />}
          </svg>
          <span>{muted ? '已静音' : '声音开启'}</span><kbd>M</kbd>
        </button>
      </header>

      <div className="layout">
        <figure className="game">
          <figcaption className="game-caption" id="stage-caption" aria-live="polite">
            <span className="stage-index">第 {pad(levelIndex + 1)} / {pad(levelCount)} 关</span>
            <span className="stage-name" data-testid="level-name">{hud?.name ?? '初录'}</span>
          </figcaption>
          <div className="screen" data-status={status} data-testid="screen">
            <canvas ref={canvas} tabIndex={0} aria-label="回声游戏画面" aria-describedby="stage-caption objective" />
            {status !== 'playing' && (
              <div className="overlay" role="region" aria-label="游戏菜单" data-testid="overlay">
                {status === 'title' && (
                  <div className="overlay-content">
                    <h2>你刚刚做过的事，<br />正在重新发生</h2>
                    <p><span className="keyboard-intro">用方向键移动。按 E 录下一段路，再按 E 让回声重走原路。</span><span className="touch-intro">用方向键移动。点「开始录制」走一段路，再点「放出回声」。</span></p>
                    <button className="primary-button" type="button" onClick={() => action('start')} data-testid="start">开始游戏 <kbd>Enter</kbd></button>
                  </div>
                )}
                {status === 'cleared' && (
                  <div className="overlay-content">
                    <h2>关卡通过</h2>
                    <p>{hud?.name} · 本关 {hud?.moves ?? 0} 步</p>
                    <button className="primary-button" type="button" onClick={() => action('next')} data-testid="next">下一关 <kbd>Enter</kbd></button>
                  </div>
                )}
                {status === 'lost' && (
                  <div className="overlay-content">
                    <h2>信号中断</h2>
                    <p>危险区截断了行动。重开后可以录制一条新路线。</p>
                    <button className="primary-button" type="button" onClick={() => action('restart')} data-testid="retry">重试本关 <kbd>R</kbd></button>
                  </div>
                )}
                {status === 'won' && (
                  <div className="overlay-content">
                    <h2>回声归档</h2>
                    <p>全部 {levelCount} 关通过 · 共 {hud?.totalMoves ?? 0} 步</p>
                    <button className="primary-button" type="button" onClick={() => action('restart')} data-testid="again">从第一关重玩 <kbd>R</kbd></button>
                  </div>
                )}
              </div>
            )}
          </div>
          <ul className="legend" aria-label="地图图例">
            <li><i className="legend-mark player" />玩家</li>
            <li><i className="legend-mark echo" />回声</li>
            <li><i className="legend-mark plate" />压板</li>
            <li><i className="legend-mark exit" />出口</li>
            {levelIndex === levelCount - 1 && <li><i className="legend-mark hazard" />危险区 · 琥珀色预警 · 红色致命</li>}
          </ul>
          <div className="touch-controls" role="group" aria-label="触屏操作">
            <div className="touch-pad" role="group" aria-label="触屏方向键">
              {directionKeys.map(({ direction, symbol, name }) => (
                <button key={direction} type="button" aria-label={name} disabled={!playing} data-direction={direction}
                  onPointerDown={(event) => press(direction, event)}
                  onLostPointerCapture={() => controller.current?.release(direction)}
                  onPointerUp={() => controller.current?.release(direction)}
                  onPointerCancel={() => controller.current?.release(direction)}
                  onKeyDown={(event) => {
                    if (event.key !== ' ' && event.key !== 'Enter') return
                    event.preventDefault()
                    if (!event.repeat) controller.current?.press(direction)
                  }}
                  onKeyUp={(event) => {
                    if (event.key === ' ' || event.key === 'Enter') controller.current?.release(direction)
                  }}
                  onBlur={() => controller.current?.release(direction)}>{symbol}</button>
              ))}
            </div>
            <div className="touch-actions">
              <button className="primary-button" type="button" onClick={() => action('echo')} disabled={!playing} data-testid="touch-record">{echoLabel} <kbd>E</kbd></button>
              <button className="quiet-button" type="button" onClick={() => action('restart')} disabled={status === 'title'} data-testid="touch-restart">重开 <kbd>R</kbd></button>
            </div>
          </div>
        </figure>

        <aside className="side" aria-label="关卡状态和操作">
          <section className="panel" aria-label="关卡目标">
            <div className="panel-head"><h2>当前目标</h2></div>
            <p id="objective" className="objective" data-testid="objective">{hud?.objective ?? '用录下的行动打开门，走到出口。'}</p>
            <ol className="stage-steps" aria-label="关卡进度">
              {Array.from({ length: levelCount }, (_, index) => {
                const done = status === 'won' || index < levelIndex || index === levelIndex && status === 'cleared'
                return <li key={index} className={done ? 'is-done' : index === levelIndex ? 'is-current' : undefined}
                  aria-current={index === levelIndex ? 'step' : undefined} aria-label={`第 ${index + 1} 关${done ? ' 已通过' : ''}`}>{pad(index + 1)}</li>
              })}
            </ol>
          </section>

          <section className="panel recording-panel" aria-label="回声录制">
            <div className="panel-head">
              <h2>回声录制</h2>
              <span className="mode" data-mode={replay ? 'replay' : phase} role="status" data-testid="phase">{phaseLabel[phase]}</span>
            </div>
            <figure className="tape">
              <div className="tape-track" role="progressbar" aria-label="回声进度" aria-valuenow={progress}>
                <div className="tape-fill" style={{ '--fill': `${progress}%` } as CSSProperties} data-mode={phase} />
              </div>
              <figcaption><span>{replay ? '回放节拍' : '录制容量'}</span><span className="tape-count">{pad(displayedPulse)} / {pad(displayedLength)}</span></figcaption>
            </figure>
            <div className="actions">
              <button className="primary-button" type="button" onClick={() => action('echo')} disabled={!playing} data-testid="record">{echoLabel} <kbd>E</kbd></button>
              <button className="quiet-button" type="button" onClick={() => action('restart')} disabled={status === 'title'} data-testid="restart">重开 <kbd>R</kbd></button>
            </div>
            {playing && hud?.hint && <p className="hint" data-testid="hint">{hud.hint}</p>}
          </section>

          <section className="panel controls-panel" aria-label="键盘操作">
            <h2>键盘操作</h2>
            <dl className="controls">
              <div><dt>移动</dt><dd><kbd>↑</kbd><kbd>↓</kbd><kbd>←</kbd><kbd>→</kbd><kbd>WASD</kbd></dd></div>
              <div><dt>录制／放出回声</dt><dd><kbd>E</kbd></dd></div>
              <div><dt>重开</dt><dd><kbd>R</kbd></dd></div>
            </dl>
          </section>
        </aside>
      </div>
    </main>
  )
}
