import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import {
  Aperture, ArrowDownToLine, ChevronDown, Crosshair, Focus, Hand, Maximize, Minimize,
  Minus, MousePointer2, Plus, Ruler, Sparkles, Trash2, Triangle, Undo2, Waves,
} from 'lucide-react';
import { Bench, type BenchHandle } from './Bench';
import { MATERIAL_LABELS, type BenchStats, type BenchTool, type Element, type ElementKind, type HitSample, type Vec } from './model';
import { DEFAULT_MAX_BOUNCES, refractiveIndex } from './optics';
import { ELEMENT_NAMES, makeElement, PRESETS } from './scenes';
import './styles.css';

type Snapshot = { elements: Element[]; selectedId: string | null; presetId: string | null };

const toolInfo = [
  { id: 'select', label: '选择', shortcut: 'V', icon: MousePointer2 },
  { id: 'pan', label: '平移', shortcut: 'H', icon: Hand },
  { id: 'source', label: '光源', shortcut: '1', icon: Sparkles },
  { id: 'prism', label: '棱镜', shortcut: '2', icon: Triangle },
  { id: 'mirror', label: '反射镜', shortcut: '3', icon: MirrorIcon },
  { id: 'lens', label: '透镜', shortcut: '4', icon: LensIcon },
  { id: 'barrier', label: '挡板', shortcut: '5', icon: BarrierIcon },
] as const;

function MirrorIcon({ size = 20 }: { size?: number }) {
  return <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.65" strokeLinecap="round" aria-hidden><path d="M6 19 18 5M10 19h4M15 14h4M19 9h2" /></svg>;
}

function LensIcon({ size = 20 }: { size?: number }) {
  return <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.65" strokeLinejoin="round" aria-hidden><path d="M12 2.8c-8 6.2-8 12.2 0 18.4 8-6.2 8-12.2 0-18.4Z" /><path d="M2.5 12h3m13 0h3" strokeLinecap="round" /></svg>;
}

function BarrierIcon({ size = 20 }: { size?: number }) {
  return <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.65" strokeLinecap="round" aria-hidden><path d="M12 3v6m0 6v6M9 3v6m0 6v6M3 12h15m-3-3 3 3-3 3" /></svg>;
}

function BrandMark() {
  return <svg viewBox="0 0 42 42" fill="none" aria-hidden>
    <path d="M20.5 4.5 36 32H5L20.5 4.5Z" fill="#12132C" stroke="#A6A4FF" strokeWidth="1.3" />
    <path d="M6 19.5h12l15.3 6.8" stroke="#F1EBFF" strokeWidth="1.2" strokeLinecap="round" />
    <path d="m32.4 25.9 6.7 1.2m-5.3 1.4 5 2m-3.5.4 3.5 2.6" stroke="#9D96FF" strokeWidth=".9" strokeLinecap="round" />
    <path d="m18 19.5 2.5-15 4.7 26.9" stroke="#7B72E4" strokeWidth="1" opacity=".75" />
  </svg>;
}

function PresetThumb({ index }: { index: number }) {
  const common = { fill: 'none', strokeLinecap: 'round', strokeLinejoin: 'round' } as const;
  const drawings = [
    <g {...common} key="prism"><path d="M48 11 68 46H28L48 11Z" fill="#A497FF" fillOpacity=".12" stroke="#A89CFF" /><path d="M5 27h35l19 4 23 9M40 27l18 6 21 13" stroke="#C6B9FF" opacity=".8" /><path d="m48 11 6 34" stroke="#806DE4" opacity=".7" /></g>,
    <g {...common} key="waveguide"><rect x="13" y="17" width="65" height="23" rx="2" fill="#42E1D0" fillOpacity=".12" stroke="#61DACE" /><path d="m10 36 12-13 15 16 15-21 15 20 13-14" stroke="#89F0DB" /><path d="M9 46h71" stroke="#40776F" strokeDasharray="2 4" /></g>,
    <g {...common} key="lenses"><path d="M34 11q-15 18 0 36 15-18 0-36Zm28 4q-11 14 0 28 11-14 0-28Z" fill="#69B4FF" fillOpacity=".15" stroke="#7EBFFF" /><path d="m7 21 27 1 28 10 20 3M7 38l27-1 28-10 20-2M7 29h75" stroke="#9AD5FF" opacity=".8" /></g>,
    <g {...common} key="sculpture"><path d="M20 10Q10 29 20 48m48-38q10 19 0 38" stroke="#D681C7" strokeWidth="1.5" /><path d="m44 28 24-13L18 38l51 4L17 23l49-5M44 31 18 16l51 20L20 44l50-21-50-5" stroke="#EEA7D7" opacity=".75" /><circle cx="44" cy="29" r="2" fill="#F3B9E5" /></g>,
  ];
  return <svg viewBox="0 0 88 58" aria-hidden>{drawings[index % drawings.length]}</svg>;
}

function HeaderButton({ children, label, active, onClick }: { children: ReactNode; label: string; active?: boolean; onClick: () => void }) {
  return <button type="button" className={`header-button${active ? ' is-active' : ''}`} title={label} aria-label={label} aria-pressed={active} onClick={onClick}>{children}</button>;
}

function Switch({ label, value, onToggle }: { label: string; value: boolean; onToggle: () => void }) {
  return <button type="button" role="switch" aria-label={label} aria-checked={value} className={`switch${value ? ' is-on' : ''}`} onClick={onToggle}><span /></button>;
}

function RangeField({ label, value, min, max, step = 1, readout, onChange, onStart, spectral = false }: {
  label: string; value: number; min: number; max: number; step?: number; readout?: string;
  onChange: (value: number) => void; onStart?: () => void; spectral?: boolean;
}) {
  const fill = Math.max(0, Math.min(100, (value - min) / (max - min) * 100));
  return <label className={`range-field${spectral ? ' spectral-range' : ''}`}>
    <span className="field-line"><span>{label}</span><output>{readout ?? value}</output></span>
    <input type="range" aria-label={label} value={value} min={min} max={max} step={step}
      style={spectral ? undefined : { backgroundImage: `linear-gradient(to right, var(--accent) ${fill}%, var(--rail) ${fill}%)` }}
      onPointerDown={onStart}
      onKeyDown={(event) => { if (!event.repeat && ['ArrowLeft', 'ArrowRight', 'ArrowDown', 'ArrowUp', 'Home', 'End', 'PageDown', 'PageUp'].includes(event.key)) onStart?.(); }}
      onChange={(event) => onChange(event.currentTarget.valueAsNumber)} />
  </label>;
}

function SelectField({ label, value, onChange, children }: { label: string; value: string; onChange: (value: string) => void; children: ReactNode }) {
  return <label className="select-field"><span>{label}</span><span className="select-box"><select aria-label={label} value={value} onChange={(event) => onChange(event.currentTarget.value)}>{children}</select><ChevronDown size={14} aria-hidden /></span></label>;
}

function normalizedAngle(angle: number) {
  const normalized = ((angle + 180) % 360 + 360) % 360 - 180;
  return normalized === -180 && angle > 0 ? 180 : normalized;
}

function ElementFields({ element, edit, onStart }: { element: Element; edit: (patch: Partial<Element>, discrete?: boolean) => void; onStart: () => void }) {
  const field = (key: string, label: string, value: number, min: number, max: number, step = 1, readout?: string, spectral?: boolean) =>
    <RangeField key={key} label={label} value={value} min={min} max={max} step={step} readout={readout} spectral={spectral} onStart={onStart} onChange={(next) => edit({ [key]: next })} />;
  const material = (optical: Extract<Element, { kind: 'prism' | 'lens' }>) => <>
    <SelectField label="光学材料" value={optical.material} onChange={(value) => edit({ material: value as typeof optical.material }, true)}>
      {Object.entries(MATERIAL_LABELS).map(([value, label]) => <option value={value} key={value}>{label}</option>)}
    </SelectField>
    <div className="index-readout"><span>基准折射率 <small>589.3 nm</small></span><output>{refractiveIndex(optical.material, 589.3, optical.indexOffset).toFixed(4)}</output></div>
  </>;
  const angle = normalizedAngle(element.angle);
  return <>
    {element.kind === 'source' && <>
      <SelectField label="光源模式" value={element.mode} onChange={(value) => edit({ mode: value as typeof element.mode, rays: value === 'white' ? Math.min(18, element.rays) : element.rays }, true)}><option value="white">白光 · 可见光谱</option><option value="mono">单色 · 可调波长</option></SelectField>
      {element.mode === 'mono' && field('wavelength', '波长', element.wavelength, 380, 700, 1, `${element.wavelength} nm`, true)}
      {field('width', '光束宽度', element.width, 0, 260, 1, `${Math.round(element.width)}`)}
      {field('spread', '发散角', element.spread, 0, 120, .5, `${element.spread.toFixed(1)}°`)}
      {field('rays', '光束采样', element.rays, 1, element.mode === 'white' ? 18 : 64)}
      {field('power', '相对光功率', element.power, .01, 4, .01, `${Math.round(element.power * 100)}%`)}
    </>}
    {element.kind === 'prism' && <>
      {material(element)}
      {field('indexOffset', '折射率微调', element.indexOffset, -.08, .4, .001, `${element.indexOffset >= 0 ? '+' : ''}${element.indexOffset.toFixed(3)}`)}
      <SelectField label="几何形状" value={element.shape} onChange={(value) => edit({ shape: value as typeof element.shape, height: value === 'triangle' ? element.size * Math.sqrt(3) / 2 : element.height }, true)}><option value="triangle">等边三角形</option><option value="slab">矩形玻璃板</option></SelectField>
      <RangeField label={element.shape === 'triangle' ? '边长' : '长度'} value={element.size} min={30} max={900} readout={`${Math.round(element.size)}`} onStart={onStart} onChange={(size) => edit({ size, height: element.shape === 'triangle' ? size * Math.sqrt(3) / 2 : element.height })} />
      {element.shape === 'slab' && field('height', '高度', element.height, 18, 350, 1, `${Math.round(element.height)}`)}
    </>}
    {element.kind === 'lens' && <>
      {material(element)}
      {field('indexOffset', '折射率微调', element.indexOffset, -.08, .4, .001, `${element.indexOffset >= 0 ? '+' : ''}${element.indexOffset.toFixed(3)}`)}
      {field('radius', '曲率半径', element.radius, 30, 550, 1, `${Math.round(element.radius)}`)}
      {field('aperture', '设计口径', element.aperture, 20, 320, 1, `${Math.round(element.aperture)}`)}
      {field('thickness', '中心厚度', element.thickness, 6, 135, 1, `${Math.round(element.thickness)}`)}
    </>}
    {element.kind === 'mirror' && <>
      <SelectField label="镜面形状" value={element.curvature ? 'arc' : 'flat'} onChange={(value) => edit({ curvature: value === 'flat' ? 0 : Math.max(150, element.length / 2 + 1) }, true)}><option value="flat">平面</option><option value="arc">圆弧曲面</option></SelectField>
      {field('length', '镜面长度', element.length, 20, 550, 1, `${Math.round(element.length)}`)}
      {element.curvature > 0 && field('curvature', '曲率半径', element.curvature, Math.ceil(element.length / 2), 1000, 1, `${Math.round(Math.max(element.length / 2, element.curvature))}`)}
      {field('reflectivity', '反射率', element.reflectivity, 0, 1, .01, `${Math.round(element.reflectivity * 100)}%`)}
    </>}
    {element.kind === 'barrier' && <>
      {field('length', '挡板长度', element.length, 20, 800, 1, `${Math.round(element.length)}`)}
      {field('gap', '狭缝宽度', element.gap, 0, Math.floor(element.length), 1, `${Math.round(Math.min(element.length, element.gap))}`)}
    </>}
    {field('angle', '旋转角度', angle, -180, 180, .1, `${angle.toFixed(1)}°`)}
  </>;
}

function MeasuredHit({ hit }: { hit: HitSample | null }) {
  if (!hit) return <p className="measure-invite">悬停或点击光线与元件的交点，读取光学数据。</p>;
  return <div className="hit-details">
    <div className="hit-wavelength"><strong>{hit.wavelength} nm</strong><span>{hit.tir ? '全反射' : '界面读数'}</span></div>
    <dl>
      <div><dt>入射角</dt><dd>{hit.incidentAngle.toFixed(2)}°</dd></div>
      <div><dt>折射角</dt><dd>{hit.refractedAngle === null ? '—' : `${hit.refractedAngle.toFixed(2)}°`}</dd></div>
      <div><dt>两侧折射率</dt><dd>{hit.n1.toFixed(4)} → {hit.n2.toFixed(4)}</dd></div>
      <div><dt>反射功率占比</dt><dd>{(hit.reflectance * 100).toFixed(2)}%</dd></div>
    </dl>
  </div>;
}

function App() {
  const [scene, setScene] = useState<Snapshot>(() => ({ elements: PRESETS[0].elements, selectedId: PRESETS[0].selectedId, presetId: PRESETS[0].id }));
  const sceneRef = useRef(scene);
  const history = useRef<Snapshot[]>([]);
  const editStart = useRef<Snapshot | null>(null);
  const [undoCount, setUndoCount] = useState(0);
  const [tool, setTool] = useState<BenchTool>('select');
  const [bounceLimit, setBounceLimit] = useState(DEFAULT_MAX_BOUNCES);
  const [measure, setMeasure] = useState(false);
  const [immersive, setImmersive] = useState(false);
  const [stats, setStats] = useState<BenchStats>({ emitted: 0, segments: 0, truncated: false });
  const [hit, setHit] = useState<HitSample | null>(null);
  const [zoom, setZoom] = useState(1);
  const bench = useRef<BenchHandle>(null);
  const selected = scene.elements.find((element) => element.id === scene.selectedId);
  const preset = PRESETS.find((item) => item.id === scene.presetId);

  const update = useCallback((next: Snapshot) => {
    sceneRef.current = next;
    setScene(next);
  }, []);

  const pushUndo = useCallback((snapshot: Snapshot) => {
    history.current.push(snapshot);
    if (history.current.length > 60) history.current.shift();
    setUndoCount(history.current.length);
  }, []);

  const record = useCallback(() => {
    editStart.current = null;
    pushUndo(sceneRef.current);
  }, [pushUndo]);

  const beginEdit = useCallback(() => { editStart.current = sceneRef.current; }, []);

  const undo = useCallback(() => {
    editStart.current = null;
    const previous = history.current.pop();
    if (!previous) return;
    update(previous);
    setUndoCount(history.current.length);
    setHit(null);
    setTool('select');
  }, [update]);

  const select = useCallback((id: string | null) => {
    const current = sceneRef.current;
    if (current.selectedId !== id) update({ ...current, selectedId: id });
  }, [update]);

  const change = useCallback((id: string, patch: Partial<Element>) => {
    const current = sceneRef.current;
    const target = current.elements.find((element) => element.id === id);
    if (!target || Object.entries(patch).every(([key, value]) => target[key as keyof Element] === value)) return;
    if (editStart.current) {
      pushUndo(editStart.current);
      editStart.current = null;
    }
    update({ ...current, elements: current.elements.map((element) => element.id === id ? { ...element, ...patch } as Element : element) });
  }, [pushUndo, update]);

  const add = useCallback((kind: ElementKind, point: Vec) => {
    const element = makeElement(kind, point);
    record();
    const current = sceneRef.current;
    update({ ...current, elements: [...current.elements, element], selectedId: element.id });
    setTool('select');
  }, [record, update]);

  const remove = useCallback(() => {
    const current = sceneRef.current;
    if (!current.selectedId) return;
    record();
    update({ ...current, elements: current.elements.filter((element) => element.id !== current.selectedId), selectedId: null });
    setHit(null);
  }, [record, update]);

  const clear = () => {
    if (!sceneRef.current.elements.length) return;
    record();
    update({ elements: [], selectedId: null, presetId: null });
    setHit(null);
    setTool('select');
  };

  const openPreset = (next: typeof PRESETS[number]) => {
    if (next.elements === sceneRef.current.elements && next.selectedId === sceneRef.current.selectedId) return;
    record();
    update({ elements: next.elements, selectedId: next.selectedId, presetId: next.id });
    setTool('select');
    setHit(null);
    bench.current?.resetView();
  };

  const toggleMeasure = useCallback(() => {
    setMeasure((value) => !value);
    setHit(null);
    setTool('select');
  }, []);

  const updateStats = useCallback((newStats: BenchStats) => {
    setStats((previous) => previous.emitted === newStats.emitted && previous.segments === newStats.segments && previous.truncated === newStats.truncated ? previous : newStats);
  }, []);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const focus = event.target instanceof HTMLElement ? event.target : null;
      if (focus?.closest('input:not([type=range]),textarea,[contenteditable=true]')) return;
      const key = event.key.toLowerCase();
      if ((event.ctrlKey || event.metaKey) && key === 'z' && !event.shiftKey) {
        event.preventDefault(); undo(); return;
      }
      if (event.ctrlKey || event.metaKey || event.altKey) return;
      if (key === 'escape') {
        setImmersive(false); setTool('select'); bench.current?.clearMeasure(); return;
      }
      if (focus?.closest('input,select')) return;
      if (key === 'delete' || key === 'backspace') {
        event.preventDefault(); remove(); return;
      }
      if (key === 'm') toggleMeasure();
      if (key === '0') bench.current?.resetView();
      if (key === 'f') setImmersive((value) => !value);
      const matchingTool = toolInfo.find((item) => item.shortcut.toLowerCase() === key);
      if (matchingTool) setTool(matchingTool.id);
      if (event.code !== 'BracketLeft' && event.code !== 'BracketRight') return;
      const active = sceneRef.current.elements.find((element) => element.id === sceneRef.current.selectedId);
      if (!active) return;
      event.preventDefault();
      if (!event.repeat) beginEdit();
      const delta = (event.code === 'BracketRight' ? 1 : -1) * (event.shiftKey ? 15 : 1);
      change(active.id, { angle: normalizedAngle(active.angle + delta) });
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [beginEdit, change, remove, toggleMeasure, undo]);

  const activeToolLabel = toolInfo.find((item) => item.id === tool)?.label;
  const placement = tool !== 'select' && tool !== 'pan';

  return <div className={`laboratory${immersive ? ' is-immersive' : ''}`}>
    <header className="topbar">
      <div className="identity">
        <div className="brand"><BrandMark /><span>LUMINA</span></div>
        <span className="brand-divider" aria-hidden />
        <h1>实时光学实验室</h1>
      </div>
      <div className="top-actions">
        <HeaderButton label="精密测量" active={measure} onClick={toggleMeasure}><Ruler size={17} /><span>精密测量</span></HeaderButton>
        <HeaderButton label={immersive ? '退出观赏' : '观赏模式'} active={immersive} onClick={() => setImmersive(!immersive)}>{immersive ? <Minimize size={17} /> : <Maximize size={17} />}<span>{immersive ? '退出观赏' : '观赏模式'}</span></HeaderButton>
        <span className="top-divider" aria-hidden />
        <HeaderButton label="导出画布 PNG" onClick={() => bench.current?.saveImage()}><ArrowDownToLine size={18} /></HeaderButton>
      </div>
    </header>

    <main className="lab-main">
      <div className="workbench">
        <nav className="tools" aria-label="实验台工具">
          <div className="tool-group">
            {toolInfo.map(({ id, label, shortcut, icon: Icon }, index) => <div className={index === 2 ? 'separated-tool' : undefined} key={id}>
              <button type="button" aria-label={label} aria-pressed={tool === id} title={`${label} · ${shortcut}`} className={`tool-button${tool === id ? ' is-active' : ''}`} onClick={() => setTool(id)}><Icon size={19} /><span>{label}</span></button>
            </div>)}
          </div>
          <div className="tool-utilities">
            <button type="button" className="tool-button" onClick={undo} disabled={!undoCount} aria-label="撤销" title="撤销 · Ctrl+Z"><Undo2 size={17} /><span>撤销</span></button>
            <button type="button" className="tool-button" onClick={clear} disabled={!scene.elements.length} aria-label="清空画布" title="清空画布（可撤销）"><Trash2 size={17} /><span>清空</span></button>
          </div>
        </nav>

        <section className="bench-stage" aria-label="实时光学画布">
          <Bench ref={bench} elements={scene.elements} selectedId={scene.selectedId} tool={tool} measure={measure} bounceLimit={bounceLimit}
            onSelect={select} onEditStart={beginEdit} onChange={change} onAdd={add}
            onZoomChange={setZoom} onStats={updateStats} onMeasure={setHit} />
          <div className="bench-caption"><span className="bench-caption-line" aria-hidden /><div><p>{preset?.name ?? '自由实验'}</p><small>{preset?.english ?? 'FREE BENCH'}</small></div></div>
          {placement && <div className="mode-toast"><Plus size={14} /> 点击画布放置{activeToolLabel}<kbd>Esc</kbd></div>}
          {!scene.elements.length && !placement && <div className="empty-stage"><Crosshair size={30} strokeWidth={1.2} /><p>光学台为空</p><span>从工具栏添加光源和元件</span></div>}
          <div className="bench-controls" aria-label="画布视角">
            <button type="button" onClick={() => bench.current?.zoomBy(1 / 1.2)} aria-label="缩小" title="缩小"><Minus size={14} /></button>
            <output aria-label="当前缩放比例">{Math.round(zoom * 100)}%</output>
            <button type="button" onClick={() => bench.current?.zoomBy(1.2)} aria-label="放大" title="放大"><Plus size={14} /></button>
            <span aria-hidden />
            <button type="button" onClick={() => bench.current?.resetView()} aria-label="复位视角" title="复位视角 · 0"><Focus size={16} /></button>
          </div>
          <div className="bench-hint">
            <span className="desktop-hint">{measure ? '悬停交点读取法线与角度' : tool === 'pan' ? '拖动平移 · 滚轮缩放' : <><kbd>Shift</kbd> 吸附旋转 <span aria-hidden>·</span> 滚轮缩放</>}</span>
            <span className="touch-hint">{measure ? '点按交点读取法线与角度' : tool === 'pan' ? '拖动平移' : '拖动元件 · 转动圆形手柄'}</span>
          </div>
          {measure && hit && <div className="touch-hit" aria-hidden="true"><MeasuredHit hit={hit} /></div>}
        </section>

        <aside className="inspector" aria-label="实验参数">
          <div className="inspector-heading"><SlidersIcon /><h2>实验参数</h2></div>
          <div className="inspector-scroll">
            <div className="object-select">
              <SelectField label="选中元件" value={scene.selectedId ?? ''} onChange={(value) => select(value || null)}>
                <option value="">请选择元件</option>
                {scene.elements.map((element) => <option key={element.id} value={element.id}>{element.name}{scene.elements.some((other) => other.id !== element.id && other.name === element.name) && ` (${Math.round(element.x)}, ${Math.round(element.y)})`}</option>)}
              </SelectField>
            </div>
            {selected ? <div className="element-fields" key={selected.id}>
              <div className="object-kind"><span>{ELEMENT_NAMES[selected.kind]}</span><button type="button" onClick={remove} aria-label="删除选中元件" title="删除选中元件 · Delete"><Trash2 size={15} /></button></div>
              <ElementFields element={selected} onStart={beginEdit} edit={(patch, discrete) => { if (discrete) beginEdit(); change(selected.id, patch); }} />
            </div> : <div className="no-selection">在画布上选择一个元件以编辑参数。</div>}
            <div className="calculation"><RangeField label="弹射上限" value={bounceLimit} min={1} max={24} onChange={setBounceLimit} /></div>
          </div>
          <div className="measurement">
            <div className="measurement-heading"><Ruler size={16} /><span>精密测量</span><Switch label="启用精密测量" value={measure} onToggle={toggleMeasure} /></div>
            {measure && <MeasuredHit hit={hit} />}
          </div>
        </aside>
      </div>

      <section className="scene-gallery" aria-label="预设场景">
        <div className="gallery-heading"><Aperture size={17} /><h2>预设场景</h2></div>
        <div className="scene-grid">
          {PRESETS.map((item, index) => <button type="button" className={`scene-card scene-${index % 4}${scene.presetId === item.id ? ' is-active' : ''}`} aria-pressed={scene.presetId === item.id} key={item.id} onClick={() => openPreset(item)} title={item.description}>
            <span className="scene-thumb"><PresetThumb index={index} /></span>
            <span className="scene-text"><strong>{item.name}</strong><small>{item.english}</small></span>
            {scene.presetId === item.id && <span className="scene-active-mark" aria-hidden />}
          </button>)}
        </div>
      </section>
    </main>

    <footer className="statusbar">
      <div className="engine-stats"><span className="engine-marker" aria-hidden /><span><strong>{stats.emitted.toLocaleString('zh-CN')}</strong> 条发射光线</span><span className="status-divider" /><span><strong>{stats.segments.toLocaleString('zh-CN')}</strong> 段光路</span>{stats.truncated && <span className="status-limit">已达光路计算上限</span>}</div>
      <div className="spectrum-legend" aria-label="可见光波长 380 至 700 纳米"><Waves size={14} aria-hidden /><span>380</span><i /><span>700 nm</span></div>
    </footer>
  </div>;
}

function SlidersIcon() {
  return <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" aria-hidden><path d="M4 7h4m4 0h8M4 12h9m4 0h3M4 17h2m4 0h10M8 5v4m5 1v4m-7 1v4" /></svg>;
}

export default App;
