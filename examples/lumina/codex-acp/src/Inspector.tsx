import { useRef, useState } from 'react'
import type { Element, Interaction, Material } from './model'
import { KIND_NAMES, MATERIALS } from './model'
import { indexAt } from './optics'
import { spectralRgb } from './spectrum'
import './inspector.css'

export type InspectorProps = {
  element: Element | undefined
  onPatch: (patch: Partial<Element>) => void
  onBegin: () => void
  onDelete: () => void
  measurement: Interaction | null
  probe: { wavelength: number; power: number }[]
  measuring: boolean
  probePlaced: boolean
}

const RAD2DEG = 180 / Math.PI
const DEG2RAD = Math.PI / 180

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v))
const round = (v: number, digits: number) => Number(v.toFixed(digits))

function fmtPower(v: number): string {
  if (v === 0) return '0'
  return v >= 0.001 ? v.toFixed(3) : v.toExponential(2)
}

function wavelengthColor(nm: number): string {
  return `rgb(${spectralRgb(nm).join(',')})`
}

type SliderRowProps = {
  label: string
  value: number
  min: number
  max: number
  step: number
  digits?: number
  unit?: string
  onBegin: () => void
  onChange: (v: number) => void
}

function SliderRow({ label, value, min, max, step, digits = 0, unit, onBegin, onChange }: SliderRowProps) {
  const active = useRef(false)
  const end = () => { active.current = false }
  const commit = (raw: string) => {
    const v = Number(raw)
    if (!Number.isFinite(v) || v === value) return
    if (!active.current) { active.current = true; onBegin() }
    onChange(clamp(v, min, max))
  }
  return (
    <div className="insp-row">
      <div className="insp-row-head">
        <span className="insp-label">{label}</span>
        <span className="insp-val">{round(value, digits)}{unit ? <em>{unit}</em> : null}</span>
      </div>
      <input
        className="insp-range"
        type="range"
        aria-label={label}
        min={min}
        max={max}
        step={step}
        value={value}
        onChange={e => commit(e.target.value)}
        onPointerUp={end}
        onPointerCancel={end}
        onKeyUp={end}
        onBlur={end}
      />
    </div>
  )
}

type NumberFieldProps = {
  label: string
  value: number
  digits?: number
  step?: number
  min?: number
  max?: number
  unit?: string
  onBegin: () => void
  onCommit: (v: number) => void
}

function NumberField({ label, value, digits = 1, step = 1, min, max, unit, onBegin, onCommit }: NumberFieldProps) {
  const [draft, setDraft] = useState<string | null>(null)
  const active = useRef(false)
  const change = (raw: string) => {
    setDraft(raw)
    const v = Number(raw)
    if (raw.trim() === '' || !Number.isFinite(v) || v === value) return
    if (!active.current) { active.current = true; onBegin() }
    onCommit(min !== undefined || max !== undefined
      ? clamp(v, min ?? -Infinity, max ?? Infinity)
      : v)
  }
  const blur = () => { setDraft(null); active.current = false }
  return (
    <label className="insp-field">
      <span className="insp-label">{label}{unit ? <em>{unit}</em> : null}</span>
      <input
        className="insp-num"
        type="number"
        step={step}
        value={draft ?? String(round(value, digits))}
        onChange={e => change(e.target.value)}
        onBlur={blur}
      />
    </label>
  )
}

function GlassControls({ el, onBegin, onPatch }: {
  el: Extract<Element, { material: Material }>
  onBegin: () => void
  onPatch: (patch: Partial<Element>) => void
}) {
  return (
    <div className="insp-group">
      <label className="insp-field">
        <span className="insp-label">材质</span>
        <select
          className="insp-select"
          value={el.material}
          onChange={e => {
            const m = e.target.value as Material
            if (m === el.material) return
            onBegin()
            onPatch({ material: m })
          }}
        >
          {(Object.keys(MATERIALS) as Material[]).map(m => (
            <option key={m} value={m}>{MATERIALS[m]}</option>
          ))}
        </select>
      </label>
      {el.material === 'custom' ? (
        <div className="insp-grid2">
          <NumberField
            label="折射率 n_d" unit="587.56 nm" value={el.index} digits={4} step={0.001} min={1} max={3}
            onBegin={onBegin} onCommit={v => onPatch({ index: v })}
          />
          <NumberField
            label="柯西 B" unit="μm²" value={el.dispersion} digits={5} step={0.0005} min={0} max={0.2}
            onBegin={onBegin} onCommit={v => onPatch({ dispersion: v })}
          />
        </div>
      ) : (
        <p className="insp-note">n_d {indexAt(el.material, 587.56).toFixed(4)} · Sellmeier 色散</p>
      )}
    </div>
  )
}

function KindControls({ el, onBegin, onPatch }: {
  el: Element
  onBegin: () => void
  onPatch: (patch: Partial<Element>) => void
}) {
  switch (el.kind) {
    case 'source':
      return (
        <div className="insp-group">
          <div className="insp-seg" role="group" aria-label="光谱类型">
            {(['white', 'mono'] as const).map(s => (
              <button
                key={s}
                type="button"
                className={el.spectrum === s ? 'insp-seg-on' : ''}
                aria-pressed={el.spectrum === s}
                onClick={() => {
                  if (el.spectrum === s) return
                  onBegin()
                  onPatch({ spectrum: s })
                }}
              >{s === 'white' ? '白光' : '单色光'}</button>
            ))}
          </div>
          {el.spectrum === 'mono' ? (
            <SliderRow
              label="波长" value={el.wavelength} min={380} max={700} step={1} unit="nm"
              onBegin={onBegin} onChange={v => onPatch({ wavelength: v })}
            />
          ) : (
            <SliderRow
              label="每波长采样" value={el.samples} min={1} max={61} step={2} unit="条"
              onBegin={onBegin} onChange={v => onPatch({ samples: v })}
            />
          )}
          <SliderRow
            label="发光宽度" value={el.width} min={2} max={160} step={1}
            onBegin={onBegin} onChange={v => onPatch({ width: v })}
          />
          <SliderRow
            label="发散角（全角）" value={round(el.spread * RAD2DEG, 1)} min={0} max={120} step={0.5} digits={1} unit="°"
            onBegin={onBegin} onChange={v => onPatch({ spread: v * DEG2RAD })}
          />
          <SliderRow
            label="相对功率" value={el.power} min={0.1} max={3} step={0.05} digits={2}
            onBegin={onBegin} onChange={v => onPatch({ power: v })}
          />
        </div>
      )
    case 'prism':
      return (
        <div className="insp-group">
          <SliderRow
            label="棱镜边长" value={el.size} min={60} max={320} step={2}
            onBegin={onBegin} onChange={v => onPatch({ size: v })}
          />
          <GlassControls el={el} onBegin={onBegin} onPatch={onPatch} />
        </div>
      )
    case 'mirror':
      return (
        <div className="insp-group">
          <SliderRow
            label="镜面长度" value={el.length} min={40} max={400} step={2}
            onBegin={onBegin} onChange={v => onPatch({ length: v })}
          />
          <SliderRow
            label="反射率" value={round(el.reflectivity * 100, 0)} min={10} max={100} step={1} unit="%"
            onBegin={onBegin} onChange={v => onPatch({ reflectivity: v / 100 })}
          />
        </div>
      )
    case 'lens':
      return (
        <div className="insp-group">
          <SliderRow
            label="曲率半径" value={el.radius} min={40} max={600} step={2}
            onBegin={onBegin} onChange={v => onPatch({ radius: v })}
          />
          <SliderRow
            label="通光高度" value={el.height} min={20} max={300} step={2}
            onBegin={onBegin} onChange={v => onPatch({ height: v })}
          />
          <SliderRow
            label="中心厚度" value={el.thickness} min={4} max={120} step={1}
            onBegin={onBegin} onChange={v => onPatch({ thickness: v })}
          />
          <GlassControls el={el} onBegin={onBegin} onPatch={onPatch} />
        </div>
      )
    case 'aperture':
      return (
        <div className="insp-group">
          <SliderRow
            label="挡板长度" value={el.length} min={40} max={400} step={2}
            onBegin={onBegin} onChange={v => onPatch({ length: v })}
          />
          <SliderRow
            label="狭缝宽度" value={el.gap} min={2} max={160} step={1}
            onBegin={onBegin} onChange={v => onPatch({ gap: v })}
          />
        </div>
      )
    case 'guide':
      return (
        <div className="insp-group">
          <SliderRow
            label="波导长度" value={el.length} min={100} max={700} step={5}
            onBegin={onBegin} onChange={v => onPatch({ length: v })}
          />
          <SliderRow
            label="波导高度" value={el.height} min={20} max={200} step={1}
            onBegin={onBegin} onChange={v => onPatch({ height: v })}
          />
          <GlassControls el={el} onBegin={onBegin} onPatch={onPatch} />
        </div>
      )
  }
}

function MeasurementPanel({ m }: { m: Interaction }) {
  const rows: [string, string][] = [
    ['波长', `${round(m.wavelength, 1)} nm`],
    ['入射角', `${(m.angleIn * RAD2DEG).toFixed(2)}°`],
    ['折射角', m.angleOut === null ? '—' : `${(m.angleOut * RAD2DEG).toFixed(2)}°`],
    ['折射率 n₁ → n₂', `${m.n1.toFixed(3)} → ${m.n2.toFixed(3)}`],
    ['反射率 R', `${(m.R * 100).toFixed(1)}%`],
    ['透射率 T', `${(m.T * 100).toFixed(1)}%`],
    ['相对功率', fmtPower(m.power)],
    ['交互级次', `第 ${m.depth + 1} 次`],
  ]
  return (
    <>
      {m.tir && <div className="insp-tir">全反射 · TIR</div>}
      <dl className="insp-kv">
        {rows.map(([k, v]) => (
          <div key={k}>
            <dt>{k}</dt>
            <dd>{v}</dd>
          </div>
        ))}
      </dl>
    </>
  )
}

function SpectrumPlot({ probe }: { probe: { wavelength: number; power: number }[] }) {
  const W = 248, H = 104, padL = 6, padR = 6, padT = 10, padB = 16
  const plotW = W - padL - padR
  const plotH = H - padT - padB
  const max = Math.max(1e-9, ...probe.map(p => p.power))
  const barW = Math.max(2, Math.min(9, plotW / probe.length - 2))
  const xOf = (nm: number) => padL + clamp((nm - 380) / 320, 0, 1) * plotW
  return (
    <svg className="insp-plot" viewBox={`0 0 ${W} ${H}`} role="img" aria-label="归一化相对光谱">
      <line x1={padL} y1={padT} x2={W - padR} y2={padT} stroke="#28324a" strokeDasharray="3 3" />
      <text x={padL} y={padT - 3} className="insp-plot-tick">1.0</text>
      <line x1={padL} y1={H - padB} x2={W - padR} y2={H - padB} stroke="#28324a" />
      {probe.map(p => {
        const h = (p.power / max) * plotH
        return (
          <rect
            key={p.wavelength}
            x={xOf(p.wavelength) - barW / 2}
            y={H - padB - h}
            width={barW}
            height={Math.max(h, p.power > 0 ? 1 : 0)}
            rx={1}
            fill={wavelengthColor(p.wavelength)}
          />
        )
      })}
      <text x={padL} y={H - 4} className="insp-plot-tick">380</text>
      <text x={W / 2} y={H - 4} textAnchor="middle" className="insp-plot-tick">540</text>
      <text x={W - padR} y={H - 4} textAnchor="end" className="insp-plot-tick">700 nm</text>
    </svg>
  )
}

function ProbePanel({ probe, probePlaced }: { probe: { wavelength: number; power: number }[]; probePlaced: boolean }) {
  if (!probePlaced) {
    return <p className="insp-empty">尚未放置探针。在光路下游放置探针后，这里会显示接收到的相对光谱与各谱线功率。</p>
  }
  if (probe.length === 0) {
    return <p className="insp-empty">探针未接收到光线。检查光源是否开启、光路是否被遮挡，或移动探针到光束经过的位置。</p>
  }
  const total = probe.reduce((s, p) => s + p.power, 0)
  const peak = probe.reduce((a, b) => (b.power > a.power ? b : a))
  return (
    <>
      <SpectrumPlot probe={probe} />
      <div className="insp-stats">
        <span>峰值 <b>{round(peak.wavelength, 0)} nm</b></span>
        <span>总功率 <b>{fmtPower(total)}</b></span>
        <span><b>{probe.length}</b> 条</span>
      </div>
      <div className="insp-spectral">
        {probe.map(p => (
          <div key={p.wavelength} className="insp-spectral-row">
            <i style={{ background: wavelengthColor(p.wavelength) }} />
            <span>{round(p.wavelength, 0)} nm</span>
            <span className="insp-spectral-p">{fmtPower(p.power)}</span>
          </div>
        ))}
      </div>
    </>
  )
}

export default function Inspector({
  element, onPatch, onBegin, onDelete, measurement, probe, measuring, probePlaced,
}: InspectorProps) {
  return (
    <aside className="insp">
      <section className="insp-sec">
        <h3 className="insp-h">元件属性</h3>
        {element ? (
          <>
            <div className="insp-title">
              <span className="insp-name">{element.label || KIND_NAMES[element.kind]}</span>
              <span className="insp-kind">{KIND_NAMES[element.kind]}</span>
            </div>
            <div className="insp-id">#{element.id}</div>
            <div className="insp-grid3">
              <NumberField
                label="X" value={element.x} digits={1} step={1} min={-100000} max={100000}
                onBegin={onBegin} onCommit={v => onPatch({ x: v })}
              />
              <NumberField
                label="Y" value={element.y} digits={1} step={1} min={-100000} max={100000}
                onBegin={onBegin} onCommit={v => onPatch({ y: v })}
              />
              <NumberField
                label="角度" unit="°" value={element.angle * RAD2DEG} digits={2} step={0.5}
                onBegin={onBegin} onCommit={v => onPatch({ angle: v * DEG2RAD })}
              />
            </div>
            <KindControls el={element} onBegin={onBegin} onPatch={onPatch} />
            <button type="button" className="insp-delete" onClick={onDelete}>删除元件</button>
          </>
        ) : (
          <p className="insp-empty">未选中元件。在画布中点选任意元件，这里会显示它的类型、位置与全部可调参数。</p>
        )}
      </section>

      {measuring && (
        <section className="insp-sec">
          <h3 className="insp-h">交点测量</h3>
          {measurement ? (
            <MeasurementPanel m={measurement} />
          ) : (
            <p className="insp-empty">测量模式已开启：点击光线与元件的交点，读取入射 / 折射角、两侧折射率与菲涅耳 R / T。</p>
          )}
        </section>
      )}

      {measuring && <section className="insp-sec">
        <h3 className="insp-h">探针光谱</h3>
        <ProbePanel probe={probe} probePlaced={probePlaced} />
      </section>}
    </aside>
  )
}
