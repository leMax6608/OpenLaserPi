import { Analysis } from './Extensions'
import { useEffect, useRef, useState } from 'react'
import { Focus, Maximize2, Minus, Plus } from 'lucide-react'
import type { Preview, Bounds, Profile } from '../api/types'
import { useLang } from '../locales'
import { useApp } from './context'
import { IconButton, KeyValue, Notice } from './ui'
import { duration } from '../utils/format'

export function PreviewSummary({ report, profile }: { report: Preview; profile: Profile }) {
  const { t, number } = useLang()
  const b = report.markBounds ?? report.bounds
  return (
    <>
      <KeyValue
        items={[
          [t('bounds'), number(b[2] - b[0]) + ' × ' + number(b[3] - b[1]) + ' mm'],
          [t('jobProgramTime'), duration(report.seconds)],
          [t('travel'), number(report.travel, ' mm')],
          [t('mark'), number(report.burn, ' mm')],
          [t('jobProgramFeed'), number(report.maxFeed, ' mm/min', 0)],
          [t('pwm'), number((100 * report.maxPower) / (profile.maxPower || 1), ' %')],
        ]}
      />
      <Analysis report={report} />
      <small>
        {t('previewInfo')} {t('powerHelp')}
      </small>
    </>
  )
}

function gridUnit(scale: number) {
  const min = 50 / scale
  const base = 10 ** Math.floor(Math.log10(min))
  return [1, 2, 5, 10].find((f) => f * base >= min)! * base
}
export function Toolpath({
  report,
  profile,
  completed = 0,
  compact = false,
  live = true,
  highlight,
}: {
  report: Preview
  profile: Profile
  completed?: number
  compact?: boolean
  live?: boolean
  highlight?: { first: number; last: number }
}) {
  const canvas = useRef<HTMLCanvasElement>(null)
  const { t, theme, number, decimal } = useLang()
  const {
    online,
    status: { machine: m },
  } = useApp()
  const width = profile.width || 400,
    height = profile.height || 400
  const bed: Bounds = [0, 0, width, height]
  const [view, setView] = useState<Bounds>(compact ? bed : (report.markBounds ?? report.bounds))
  const [pan, setPan] = useState([0, 0])
  const [zoom, setZoom] = useState(1)
  const [travel, showTravel] = useState(true)
  const [burn, showBurn] = useState(true)
  const [arrows, direction] = useState(false)
  const [layer, selectLayer] = useState(-1)
  const [pointer, read] = useState<number[]>([])
  const drag = useRef<number[] | null>(null)
  const [size, resize] = useState([0, 0])
  useEffect(() => {
    const el = canvas.current!
    const observer = new ResizeObserver(() => resize([el.clientWidth, el.clientHeight]))
    observer.observe(el)
    return () => observer.disconnect()
  }, [])
  const [w, h] = size
  const scale =
    Math.max(
      0.001,
      Math.min(
        (w - 85) / Math.max(view[2] - view[0], 5),
        (h - 75) / Math.max(view[3] - view[1], 5),
      ),
    ) * zoom
  const ox = (w + 24) / 2 - ((view[2] + view[0]) / 2) * scale + pan[0]
  const oy = (h - 14) / 2 + ((view[3] + view[1]) / 2) * scale + pan[1]
  const x = live && online ? m.position?.[0] : undefined,
    y = live && online ? m.position?.[1] : undefined
  useEffect(() => {
    const el = canvas.current!,
      ctx = el.getContext('2d')
    if (!w || !h || !ctx) return
    const ratio = Math.min(2, window.devicePixelRatio || 1)
    el.width = w * ratio
    el.height = h * ratio
    ctx.scale(ratio, ratio)
    const X = (x: number) => ox + x * scale,
      Y = (y: number) => oy - y * scale
    const style = getComputedStyle(el)
    const color = (key: string) => style.getPropertyValue('--' + key).trim()
    const line = (x1: number, y1: number, x2: number, y2: number) => {
      ctx.beginPath()
      ctx.moveTo(x1, y1)
      ctx.lineTo(x2, y2)
      ctx.stroke()
    }
    ctx.fillStyle = color('surface')
    ctx.fillRect(ox, Y(height), width * scale, height * scale)
    ctx.strokeStyle = color('border')
    ctx.strokeRect(ox, Y(height), width * scale, height * scale)
    ctx.font = '11px Inter, sans-serif'
    ctx.fillStyle = color('muted')
    ctx.textAlign = 'center'
    const step = gridUnit(scale)
    ctx.save()
    ctx.beginPath()
    ctx.rect(34, 2, w - 36, h - 26)
    ctx.clip()
    ctx.strokeStyle = color('grid')
    ctx.lineWidth = 0.65
    for (let n = Math.ceil(-ox / scale / step); X(n * step) < w; n++) {
      const v = n * step
      if (v >= 0 && v <= width) line(X(v), oy, X(v), Y(height))
    }
    for (let n = Math.ceil((oy - h) / scale / step); Y(n * step) > 0; n++) {
      const v = n * step
      if (v >= 0 && v <= height) line(ox, Y(v), X(width), Y(v))
    }
    const [a, b, c, d] = report.markBounds ?? report.bounds
    ctx.strokeStyle = color('muted')
    ctx.setLineDash([5, 5])
    ctx.strokeRect(X(a), Y(d), (c - a) * scale, (d - b) * scale)
    const ink = color('engrave'),
      move = color('travel'),
      done = color('cut')
    let lastStyle = ''
    for (const [x1, y1, x2, y2, power, , index, l] of report.segments) {
      if ((!travel && !power) || (!burn && power) || (layer !== -1 && layer !== l)) continue
      const styleKey = power ? 'work' : 'travel'
      if (styleKey !== lastStyle) {
        ctx.setLineDash(power ? [] : [4, 4])
        ctx.lineWidth = power ? 1.8 : 1
        lastStyle = styleKey
      }
      ctx.strokeStyle = index <= completed ? done : power ? ink : move
      const chosen = highlight && index >= highlight.first && index <= highlight.last
      if (highlight) {
        ctx.lineWidth = chosen ? (power ? 3 : 2) : 1
        ctx.strokeStyle = chosen ? color('accent-strong') : color('muted')
      }
      ctx.globalAlpha = highlight ? (chosen ? 1 : 0.32) : power ? 0.45 + (0.55 * power) / 100 : 0.82
      const ax = X(x1),
        ay = Y(y1),
        bx = X(x2),
        by = Y(y2)
      line(ax, ay, bx, by)
      if (arrows && Math.hypot(ax - bx, ay - by) > 24) {
        const phi = Math.atan2(by - ay, bx - ax),
          mx = (ax + bx) / 2,
          my = (ay + by) / 2
        for (const delta of [-0.5, 0.5])
          line(mx, my, mx - 6 * Math.cos(phi + delta), my - 6 * Math.sin(phi + delta))
      }
    }
    ctx.globalAlpha = 1
    ctx.setLineDash([])
    ctx.lineWidth = 1.5
    const [wx, wy] = report.offset
    ctx.strokeStyle = move
    line(X(wx) - 5, Y(wy), X(wx) + 5, Y(wy))
    line(X(wx), Y(wy) - 5, X(wx), Y(wy) + 5)
    if (x != null && y != null) {
      ctx.strokeStyle = done
      ctx.beginPath()
      ctx.arc(X(x), Y(y), 6, 0, Math.PI * 2)
      ctx.stroke()
      line(X(x) - 10, Y(y), X(x) + 10, Y(y))
      line(X(x), Y(y) - 10, X(x), Y(y) + 10)
    }
    ctx.restore()
    for (let n = Math.ceil((34 - ox) / scale / step); X(n * step) < w - 16; n++) {
      const v = n * step
      if (v >= 0 && v <= width) ctx.fillText(decimal(+v.toFixed(3)), X(v), h - 7)
    }
    ctx.textAlign = 'right'
    for (let n = Math.ceil((oy - h + 25) / scale / step); Y(n * step) > 4; n++) {
      const v = n * step
      if (v >= 0 && v <= height) ctx.fillText(decimal(+v.toFixed(3)), 31, Y(v) + 4)
    }
  }, [
    report,
    scale,
    w,
    h,
    ox,
    oy,
    height,
    width,
    layer,
    travel,
    burn,
    arrows,
    completed,
    highlight,
    x,
    y,
    theme,
    decimal,
  ])
  function inspect(px: number, py: number) {
    let best = (7 / scale) ** 2
    let fields: number[] = []
    for (const [x1, y1, x2, y2, power, feed, index, l] of report.segments) {
      if (highlight && (index < highlight.first || index > highlight.last)) continue
      if ((!travel && !power) || (!burn && power) || (layer !== -1 && layer !== l)) continue
      const dx = x2 - x1,
        dy = y2 - y1
      const at = Math.max(
        0,
        Math.min(1, ((px - x1) * dx + (py - y1) * dy) / (dx * dx + dy * dy || 1)),
      )
      const delta = (px - x1 - at * dx) ** 2 + (py - y1 - at * dy) ** 2
      if (delta < best) {
        best = delta
        fields = [feed, power]
      }
    }
    read([px, py, ...fields])
  }
  function fit(target: Bounds) {
    setView(target)
    setZoom(1)
    setPan([0, 0])
  }
  const adjust = (by: number) => setZoom((v) => Math.max(0.15, Math.min(50, v * by)))
  return (
    <div className={'toolpath ' + (compact ? 'compact' : '')}>
      {!compact && (
        <div className="row small-gap">
          <IconButton label={t('fitBed')} onClick={() => fit(bed)}>
            <Maximize2 />
          </IconButton>
          <IconButton label={t('fitJob')} onClick={() => fit(report.markBounds ?? report.bounds)}>
            <Focus />
          </IconButton>
          <IconButton label={t('zoomOut')} onClick={() => adjust(0.8)}>
            <Minus />
          </IconButton>
          <IconButton label={t('zoomIn')} onClick={() => adjust(1.25)}>
            <Plus />
          </IconButton>
          <label className="check">
            <input
              type="checkbox"
              checked={travel}
              onChange={(e) => showTravel(e.target.checked)}
            />
            {t('travel')}
          </label>
          <label className="check">
            <input type="checkbox" checked={burn} onChange={(e) => showBurn(e.target.checked)} />
            {t('mark')}
          </label>
          <label className="check">
            <input type="checkbox" checked={arrows} onChange={(e) => direction(e.target.checked)} />
            {t('direction')}
          </label>
          {report.layers.length > 1 && (
            <select
              aria-label={t('layer')}
              value={layer}
              onChange={(e) => selectLayer(+e.target.value)}
            >
              <option value="-1">{t('layers')}</option>
              {report.layers.map((l, i) => (
                <option key={i} value={i}>
                  {l || '—'}
                </option>
              ))}
            </select>
          )}
        </div>
      )}
      <canvas
        aria-label={t('preview')}
        ref={canvas}
        tabIndex={compact ? -1 : 0}
        onPointerLeave={() => read([])}
        onPointerDown={(e) => {
          if (compact) return
          drag.current = [e.clientX - pan[0], e.clientY - pan[1]]
          e.currentTarget.setPointerCapture(e.pointerId)
        }}
        onPointerUp={() => (drag.current = null)}
        onPointerCancel={() => (drag.current = null)}
        onPointerMove={(e) => {
          if (compact) return
          if (drag.current) setPan([e.clientX - drag.current[0], e.clientY - drag.current[1]])
          const r = e.currentTarget.getBoundingClientRect()
          inspect((e.clientX - r.left - ox) / scale, (oy - e.clientY + r.top) / scale)
        }}
        onKeyDown={(e) => {
          if (e.key === '+' || e.key === '=') adjust(1.25)
          if (e.key === '-') adjust(0.8)
          if (e.key === '0') fit(bed)
          if (e.key.startsWith('Arrow')) {
            e.preventDefault()
            setPan([
              pan[0] + (e.key === 'ArrowRight' ? -20 : e.key === 'ArrowLeft' ? 20 : 0),
              pan[1] + (e.key === 'ArrowDown' ? -20 : e.key === 'ArrowUp' ? 20 : 0),
            ])
          }
        }}
      />
      {!compact && (
        <small className="mono" aria-label={t('positionReadout')}>
          X {number(pointer[0], '', 2)} · Y {number(pointer[1], '', 2)} mm{' '}
          {pointer.length > 2 && (
            <>
              {' '}
              · {number(pointer[2], ' mm/min', 1)} · {t('pwm')} {decimal(pointer[3])}%
            </>
          )}
        </small>
      )}
      {compact && (
        <div className="row legend">
          <small>
            <i className="line-travel" />
            {t('travel')}
          </small>
          <small>
            <i className="line-work" />
            {t('mark')}
          </small>
          <small>
            <i className="line-done" />
            {t('executed')}
          </small>
        </div>
      )}
      {report.sampled && <Notice tone="info">{t('sampled')}</Notice>}
    </div>
  )
}
