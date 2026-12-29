import { useEffect, useRef, useState, type CSSProperties } from 'react'
import { Aperture, ArrowDownRight, ArrowRight, CameraIcon, ChevronDown, CircleDot, Crosshair, Focus, Layers3, Maximize, Minus, MoveUpRight, Plus, RotateCcw, ScanLine, SlidersHorizontal, Sparkles, Sun, Trash2, Triangle, Undo2, X } from 'lucide-react'
import Board, { EMPTY_READING, traceBoard, type Metrics } from './Board'
import Inspector from './Inspector'
import { KIND_NAMES, LAB, makeElement, type Element, type Kind, type Preset } from './model'
import { HOME, makeView, paint, viewBounds } from './paint'
import { PRESETS } from './presets'

const ICONS = { source: Sun, prism: Triangle, mirror: ScanLine, lens: Focus, aperture: Aperture, guide: Layers3 }
const SCENE_ICONS = [Triangle, ScanLine, Focus, Sparkles]
const BASE_METRICS: Metrics = { emitted: 0, segments: 0, truncated: false, ms: 0 }
const KINDS = Object.keys(ICONS) as Kind[]
type Scene = { elements: Element[]; preset: string | null; selection?: string }

function ScenePreview({ preset }: { preset: Preset }) {
  const ref = useRef<HTMLCanvasElement>(null)
  useEffect(() => {
    const canvas = ref.current
    if (!canvas) return
    const width = 126, height = 63
    const view = makeView(width, height, Math.min(window.devicePixelRatio, 2), { ...HOME, zoom: 1.26 })
    const result = traceBoard(preset.elements, viewBounds(view), 12)
    paint(canvas, view, preset.elements, result.segments, { exposure: 5.8, mini: true })
  }, [preset])
  return <canvas className="scene-preview" ref={ref} aria-hidden="true" />
}

export default function App() {
  const initial = PRESETS[0]
  const [scene, setScene] = useState<Scene>(() => ({ elements: initial.elements, preset: initial.id, selection: initial.elements.find(item => item.kind === 'prism')?.id }))
  const history = useRef<Scene[]>([])
  const sceneRef = useRef(scene)
  const [undoCount, setUndoCount] = useState(0)
  const [camera, setCamera] = useState(HOME)
  const [measuring, setMeasuring] = useState(false)
  const [observing, setObserving] = useState(false)
  const [settings, setSettings] = useState(false)
  const [maxBounces, setMaxBounces] = useState(12)
  const [exposure, setExposure] = useState(3.7)
  const [metrics, setMetrics] = useState(BASE_METRICS)
  const [reading, setReading] = useState(EMPTY_READING)
  const [notice, setNotice] = useState('')
  const nextId = useRef(1)
  const lastGesture = useRef<Scene | null>(null)
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const preset = PRESETS.find(item => item.id === scene.preset)
  const selected = scene.elements.find(item => item.id === scene.selection)
  const boardName = preset?.name ?? '自由实验'

  function change(next: Scene) {
    sceneRef.current = next
    setScene(next)
  }

  function remember() {
    const now = sceneRef.current
    if (lastGesture.current === now) return
    lastGesture.current = now
    history.current = [...history.current.slice(-59), now]
    setUndoCount(history.current.length)
  }

  function patch(id: string, fields: Partial<Element>) {
    const now = sceneRef.current
    if (!now.elements.some(item => item.id === id)) return
    const elements = now.elements.map(item => item.id === id ? { ...item, ...fields } as Element : item)
    change({ ...now, elements })
    return elements
  }

  function add(kind: Kind) {
    remember()
    const now = sceneRef.current
    const offset = now.elements.filter(item => item.kind === kind).length % 5 * 22
    const element = makeElement(kind, camera.x + (kind === 'source' ? -LAB.width * 0.23 / camera.zoom : 0) + offset, camera.y + offset, `element-${nextId.current++}`)
    setMeasuring(false)
    change({ ...now, selection: element.id, elements: [...now.elements, element] })
  }

  function remove() {
    const now = sceneRef.current
    if (!now.selection) return
    remember()
    change({ ...now, selection: undefined, elements: now.elements.filter(element => element.id !== now.selection) })
  }

  function undo() {
    const previous = history.current.pop()
    if (!previous) return
    lastGesture.current = null
    setUndoCount(history.current.length)
    change(previous)
  }

  function clear() {
    if (!sceneRef.current.elements.length) return
    remember()
    change({ elements: [], preset: null })
    setMeasuring(false)
    setNotice('实验台已清空 · 可撤销')
  }

  function load(item: Preset) {
    remember()
    change({ elements: item.elements, preset: item.id, selection: item.elements.find(element => element.kind !== 'source' && element.kind !== 'aperture')?.id })
    setCamera(HOME)
    setMeasuring(false)
  }

  function measure() {
    setObserving(false)
    setMeasuring(active => !active)
  }

  function observe() {
    setMeasuring(false)
    setSettings(false)
    setObserving(active => !active)
  }

  function save() {
    canvasRef.current?.toBlob(blob => {
      if (!blob) return
      const url = URL.createObjectURL(blob)
      const link = document.createElement('a')
      link.href = url
      link.download = `Lumina-${boardName}.png`
      link.click()
      window.setTimeout(() => URL.revokeObjectURL(url), 1200)
      setNotice('光影快照已导出')
    }, 'image/png')
  }

  useEffect(() => {
    if (!notice) return
    const timer = window.setTimeout(() => setNotice(''), 2600)
    return () => clearTimeout(timer)
  }, [notice])

  useEffect(() => {
    function keys(event: KeyboardEvent) {
      const target = event.target
      if (target instanceof HTMLElement && (target.matches('input:not([type=range]), textarea') || target.isContentEditable)) return
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'z' && !event.shiftKey) {
        event.preventDefault()
        undo()
        return
      }
      if (event.ctrlKey || event.metaKey || event.altKey) return
      if (event.key === 'Escape') {
        setObserving(false)
        setMeasuring(false)
        setSettings(false)
        return
      }
      if (target instanceof HTMLElement && target.matches('input, select')) return
      if (event.key === 'Delete' || event.key === 'Backspace') {
        event.preventDefault()
        remove()
      } else if (event.code === 'BracketLeft' || event.code === 'BracketRight') {
        const active = sceneRef.current.elements.find(item => item.id === sceneRef.current.selection)
        if (!active) return
        const delta = (event.code === 'BracketLeft' ? -1 : 1) * (event.shiftKey ? 15 : 1)
        remember()
        patch(active.id, { angle: active.angle + delta * Math.PI / 180 })
        event.preventDefault()
      }
    }
    window.addEventListener('keydown', keys)
    return () => window.removeEventListener('keydown', keys)
  }, [])

  return (
    <main className={`lab ${observing ? 'is-observing' : ''}`}>
      <header className="masthead">
        <div className="brand">
          <div className="brand-mark" aria-hidden="true"><Triangle size={25} strokeWidth={1.45} /><i /></div>
          <div><h1>Lumina<span>.</span></h1><p>实时物理光学与色散实验室</p></div>
        </div>
        <div className="mast-session"><span className="online-dot" /> 实时光学实验台</div>
        <nav className="actions" aria-label="实验台工具">
          <button className={`action ${measuring ? 'active' : ''}`} aria-pressed={measuring} onClick={measure} title="精密测量"><Crosshair size={16} /><span>精密测量</span></button>
          <button className={`action ${observing ? 'active' : ''}`} aria-pressed={observing} onClick={observe} title="欣赏模式"><Maximize size={16} /><span>欣赏模式</span></button>
          <button className="action capture" onClick={save} title="导出快照"><CameraIcon size={16} /><span>导出快照</span></button>
        </nav>
      </header>

      <div className="workspace">
        <aside className="rail" aria-label="光学元件与参数">
          <section className="palette">
            <header className="rail-heading"><h2>光学元件</h2><span>＋ 添加</span></header>
            <div className="palette-grid">
              {KINDS.map(kind => {
                const Icon = ICONS[kind]
                return <button type="button" key={kind} onClick={() => add(kind)} title={`添加${KIND_NAMES[kind]}`} aria-label={`添加${KIND_NAMES[kind]}`}><Icon size={18} strokeWidth={1.5} /><span>{KIND_NAMES[kind]}</span></button>
              })}
            </div>
          </section>
          <div className="inspector-wrap">
            <Inspector element={selected} onBegin={remember} onPatch={fields => { if (selected) patch(selected.id, fields) }}
              onDelete={remove} measurement={reading.hit} probe={reading.spectrum} measuring={measuring} probePlaced={reading.placed} />
          </div>
          <div className="rail-bottom">
            <button className="action" onClick={undo} disabled={undoCount === 0} title="撤销 (Ctrl+Z)"><Undo2 size={15} /><span>撤销</span></button>
            <button className="action" onClick={clear} disabled={!scene.elements.length}><Trash2 size={15} /><span>清空</span></button>
          </div>
        </aside>

        <section className="stage" aria-label="光学实验画布">
          <header className="stage-toolbar">
            <div className="stage-title"><span className="instrument-light" /><span>光学实验台</span><span className="stage-divider" /><span className="preset-label">{boardName}</span></div>
            <div className="stage-actions">
              <button className="icon-button zoom" title="缩小" aria-label="缩小" onClick={() => setCamera({ ...camera, zoom: Math.max(0.45, camera.zoom / 1.18) })}><Minus size={16} /></button>
              <span className="zoom-text">{Math.round(camera.zoom * 100)}%</span>
              <button className="icon-button zoom" title="放大" aria-label="放大" onClick={() => setCamera({ ...camera, zoom: Math.min(3, camera.zoom * 1.18) })}><Plus size={16} /></button>
              <button className="icon-button" title="复位视角" aria-label="复位视角" onClick={() => setCamera(HOME)}><RotateCcw size={15} /></button>
              <button className={`icon-button ${settings ? 'active' : ''}`} title="追迹设置" aria-label="追迹设置" aria-expanded={settings} onClick={() => setSettings(active => !active)}><SlidersHorizontal size={16} /></button>
            </div>
            {settings && <div className="settings-popover">
              <h3>追迹设置</h3>
              <label><span>最大弹射次数</span><output>{maxBounces}</output><input type="range" min="1" max="30" value={maxBounces} onChange={event => setMaxBounces(Number(event.target.value))} /></label>
              <label><span>显示曝光</span><output>{exposure.toFixed(1)}×</output><input type="range" min="0.5" max="8" step="0.1" value={exposure} onChange={event => setExposure(Number(event.target.value))} /></label>
            </div>}
          </header>
          <div className="stage-view">
            <Board canvasRef={canvasRef} elements={scene.elements} selected={scene.selection} camera={camera} observing={observing} measuring={measuring}
              maxBounces={maxBounces} exposure={exposure} setCamera={setCamera} select={id => change({ ...sceneRef.current, selection: id })}
              begin={remember} move={patch} read={setReading} metrics={setMetrics} />
            <div className="board-heading" aria-hidden="true">
              <div className="board-index"><span /> {preset ? `实验 ${String(PRESETS.indexOf(preset) + 1).padStart(2, '0')}` : '自定义光路'}</div>
              <h2>{boardName}</h2>
              {preset && <p>{preset.description}</p>}
            </div>
            {!scene.elements.length && <div className="empty-stage"><Triangle size={36} strokeWidth={1} /><strong>空实验台</strong><p>添加光源与光学元件，或载入下方预设。</p></div>}
            {observing && <button className="action exit-view" onClick={observe}><X size={17} /> 退出欣赏</button>}
            {measuring && <div className="measure-prompt"><Crosshair size={15} /> 点击界面交点测角，点击其他位置放置光强探针</div>}
            <div className="spectrum-key" aria-hidden="true">
              <span>380 nm</span><i /><span>700 nm</span>
            </div>
            <div className="board-scale" aria-hidden="true"><ArrowDownRight size={13} /> 2D 光路</div>
            {notice && <div role="status" className="toast">{notice}</div>}
          </div>
          <footer className="stage-footer">
            <div className="trace-note"><CircleDot size={13} /><span>{metrics.emitted} 条入射光线</span><i /><span>{metrics.segments} 段光路</span><i /><span>{metrics.ms.toFixed(1)} ms</span>{metrics.truncated && <span className="limit">已达追迹上限</span>}</div>
            <span className="interaction-hint">拖动元件 · Shift 吸附 15° · Alt 拖动平移</span>
          </footer>
        </section>
      </div>

      <section className="scenes" aria-labelledby="scene-heading">
        <header className="scenes-heading"><div><ChevronDown size={17} /><h2 id="scene-heading">实验场景</h2></div><p>{preset?.caption ?? '选择场景，或在实验台上搭建自己的光路。'}</p></header>
        <div className="scene-list">
          {PRESETS.map((item, index) => {
            const Icon = SCENE_ICONS[index]
            return <button className={`scene-card ${item.id === scene.preset ? 'current' : ''}`} key={item.id} aria-pressed={item.id === scene.preset}
              style={{ '--scene-color': item.color } as CSSProperties} onClick={() => load(item)}>
              <ScenePreview preset={item} />
              <span className="scene-text"><span className="scene-name"><Icon size={15} />{item.name}</span><span>{item.description}</span></span>
              {item.id === scene.preset ? <ArrowRight size={15} className="scene-arrow" /> : <MoveUpRight size={14} className="scene-arrow" />}
            </button>
          })}
        </div>
      </section>
      <footer className="page-footer"><span>Lumina 光学实验室</span><span>几何光学 · 380–700 nm</span></footer>
    </main>
  )
}
