import { useEffect, useRef, useState, type PointerEvent } from 'react'
import { LEVELS } from './game/levels'
import { INTRO_VIEW, createSession, type Action, type View } from './game/session'
import { LOOP_TICKS, STEP_HZ, type Direction } from './game/types'

const MUTE_PREF = 'echo-signal-muted'
const counter = (number: number) => String(number).padStart(2, '0')

function readMute() {
  try { return localStorage.getItem(MUTE_PREF) === 'true' } catch { return false }
}

function Signal({ paused = false }: { paused?: boolean }) {
  return <span className={`signal-icon ${paused ? 'signal-icon--muted' : ''}`} aria-hidden="true"><i /><i /><i /><i /><i /></span>
}

function Timeline({ view }: { view: View }) {
  const level = LEVELS[view.room]
  const progress = view.tick / LOOP_TICKS

  return (
    <section className="timeline" aria-label="回声时间轴">
      <div className="panel-label"><h2>回声时间轴</h2><output aria-label="当前循环时间">{(view.tick / STEP_HZ).toFixed(1)} <span>/ 8.0 s</span></output></div>
      <div className="track-list">
        {Array.from({ length: level.echoLimit + 1 }, (_, track) => {
          const locked = track > view.count
          const label = track === 0 ? '当前' : `回声 ${counter(track)}`
          return (
            <div className={`track-row ${locked ? 'track-row--empty' : ''} ${track === 0 ? 'track-row--live' : ''}`} key={track}>
              <span>{label}</span>
              <div className="track" aria-label={locked ? '空轨' : `${label}的发射时刻`}>
                {!locked && <div className="track-fill" style={{ width: `${progress * 100}%` }} />}
                {!locked && <span className="playhead" style={{ left: `${progress * 100}%` }} />}
                {view.marks[track]?.map(mark => <span className="cue" key={mark} style={{ left: `${mark * 100}%` }} />)}
              </div>
            </div>
          )
        })}
      </div>
      <div className="track-scale" aria-hidden="true"><span>0</span><span>2</span><span>4</span><span>6</span><span>8 s</span></div>
    </section>
  )
}

function Overlay({ view, action }: { view: View; action: (action: Action) => void }) {
  if (view.mode === 'playing') return null

  if (view.mode === 'title') {
    return (
      <div className="overlay overlay--title">
        <div className="overlay-content">
          <p className="title-genre">单人时间解谜</p>
          <h1>ECHO<span>.</span><small>回声</small></h1>
          <p className="premise">你刚刚做过的事，<br />正在重新发生。</p>
          <button type="button" className="primary" onClick={() => action('primary')}><span>进入信号室 <b aria-hidden="true">→</b></span><kbd>Enter</kbd></button>
        </div>
      </div>
    )
  }

  const failed = view.mode === 'failed'
  const final = view.mode === 'campaign-clear'
  const level = LEVELS[view.room]
  return (
    <div className={`overlay overlay--result ${failed ? 'overlay--danger' : ''}`}>
      <div className="overlay-content result" aria-live="polite">
        <p className="title-genre">{failed ? 'SIGNAL LOST' : final ? 'TRANSMISSION COMPLETE' : level.subtitle}</p>
        <h1>{failed ? '信号失稳' : final ? '回声已抵达' : '信号已接通'}</h1>
        <p className="result-detail">{failed ? '你进入了橙色失稳区。' : final ? `已通过四间信号室 · ${view.totals.echoes} 道回声 · ${view.totals.attempts} 次尝试` : `信号室 ${counter(view.room + 1)} / 04 已通过`}</p>
        <button type="button" className="primary" onClick={() => action(failed || final ? 'reset' : 'primary')}>
          <span>{failed ? '重试本室' : final ? '从第一室重开' : '进入下一室'} <b aria-hidden="true">→</b></span><kbd>{failed || final ? 'R' : 'Enter'}</kbd>
        </button>
        {view.mode === 'room-clear' && <button type="button" className="repeat" onClick={() => action('reset')}>R 重打本室</button>}
      </div>
    </div>
  )
}

const directions: readonly { direction: Direction; label: string; glyph: string }[] = [
  { direction: 'up', label: '向上移动', glyph: '↑' }, { direction: 'left', label: '向左移动', glyph: '←' },
  { direction: 'down', label: '向下移动', glyph: '↓' }, { direction: 'right', label: '向右移动', glyph: '→' },
]

export function App() {
  const canvas = useRef<HTMLCanvasElement>(null)
  const session = useRef<ReturnType<typeof createSession> | null>(null)
  const [view, setView] = useState<View>(INTRO_VIEW)
  const [muted, setMuted] = useState(readMute)
  const firstMute = useRef(muted)
  const level = LEVELS[view.room]

  useEffect(() => {
    if (!canvas.current) return
    const game = createSession(canvas.current, setView, firstMute.current)
    session.current = game
    return () => { game.destroy(); session.current = null }
  }, [])

  function action(kind: Action) {
    session.current?.action(kind)
  }

  function toggleMute(clickCount: number) {
    const next = !muted
    setMuted(next)
    session.current?.mute(next)
    try { localStorage.setItem(MUTE_PREF, String(next)) } catch { /* setting remains available for this session */ }
    if (clickCount > 0) canvas.current?.focus({ preventScroll: true })
  }

  function directionPointer(event: PointerEvent<HTMLButtonElement>, direction: Direction, pressed: boolean) {
    if (pressed) {
      event.preventDefault()
      event.currentTarget.setPointerCapture(event.pointerId)
    }
    session.current?.input(direction, `pointer-${event.pointerId}`, pressed)
  }

  return (
    <div className="app" data-mode={view.mode} data-room={view.room + 1}>
      <header className="masthead">
        <div className="wordmark"><Signal /><span>ECHO</span><span className="slash">/</span><span className="wordmark-cn">回声</span></div>
        <button type="button" className="mute" aria-pressed={muted} aria-label={muted ? '开启音效' : '静音'} onClick={event => toggleMute(event.detail)}>
          <Signal paused={muted} /> <span>音效 {muted ? '关' : '开'}</span>
        </button>
      </header>

      <main className="console-layout">
        <section className="chamber" aria-label="游戏区域">
          <div className="chamber-header">
            <p className="room-label"><span className="indicator" />信号室 <b>{counter(view.room + 1)}<span> / {counter(LEVELS.length)}</span></b></p>
            <ol className="room-progress" aria-label="关卡进度">
              {LEVELS.map((item, index) => <li title={item.name} aria-label={`第 ${index + 1} 室`} aria-current={index === view.room ? 'step' : undefined} className={index < view.room || view.mode === 'campaign-clear' ? 'room-done' : ''} key={item.name}>{counter(index + 1)}</li>)}
            </ol>
          </div>
          <div className={`viewport viewport--${view.mode}`}>
            <canvas ref={canvas} tabIndex={0} aria-label="信号室地图，WASD 或方向键移动，空格发射，E 封存，R 重开">此游戏需要支持 Canvas 的浏览器。</canvas>
            <Overlay view={view} action={action} />
          </div>
          <div className="chamber-footer">
            <div className="legend"><span><i className="legend-player" />当前</span><span><i className="legend-echo" />回声</span><span><i className="legend-hazard" />失稳区</span></div>
            <span className="notice" role="status">{view.notice}</span>
          </div>
        </section>

        <aside className="instrument" aria-label="信号控制台">
          <section className="mission">
            <p className="instrument-code">{level.subtitle}</p>
            <h2>{level.name}</h2>
            <p className="objective">{level.objective}</p>
            <div className="receiver-row" aria-label="接收器状态">
              {level.receivers.map((receiver, index) => (
                <span key={receiver.id} className={view.charges[index] ? 'receiver receiver--lit' : 'receiver'} aria-label={`接收器 ${receiver.id}${view.charges[index] ? ' 已接通' : ' 待接通'}`}>
                  <i />{receiver.id}
                </span>
              ))}
              <span className={`gate-label ${view.gateOpen ? 'gate-label--open' : ''}`}>{view.gateOpen ? '门已开启' : '门锁定'}</span>
            </div>
          </section>

          <Timeline view={view} />

          <section className="controls" aria-label="游戏操作">
            <div className="panel-label"><h2>操作</h2></div>
            <div className="control-row static-control"><span>移动 / 瞄准</span><span><kbd>W</kbd><kbd>A</kbd><kbd>S</kbd><kbd>D</kbd><span className="arrows">/ ↑↓←→</span></span></div>
            <button type="button" className="control-row" disabled={view.mode !== 'playing'} onClick={() => { action('pulse'); canvas.current?.focus({ preventScroll: true }) }}><span>发射脉冲</span><kbd>Space</kbd></button>
            <button type="button" className="control-row" disabled={view.mode !== 'playing'} onClick={() => { action('seal'); canvas.current?.focus({ preventScroll: true }) }}><span>封存并回到起点</span><kbd>E</kbd></button>
            <button type="button" className="control-row" disabled={view.mode === 'title'} onClick={() => action('reset')}><span>重开</span><kbd>R</kbd></button>
          </section>

          {view.mode === 'playing' && <div className="touch-directions" aria-label="触屏方向键">
            {directions.map(({ direction, label, glyph }) => <button type="button" aria-label={label} key={direction} data-direction={direction}
              onPointerDown={event => directionPointer(event, direction, true)} onPointerUp={event => directionPointer(event, direction, false)}
              onPointerCancel={event => directionPointer(event, direction, false)} onLostPointerCapture={event => directionPointer(event, direction, false)}>{glyph}</button>)}
          </div>}
        </aside>
      </main>
    </div>
  )
}
