import { cutLabels } from '../features/path/cutLabels'
import { Analysis } from './Extensions'
import type { SourceRecord } from '../features/path/ProgramSource'
import { PathSteps } from '../features/path/PathSteps'
import { moveBounds, nearestSegment, shownSegments } from '../features/path/steps'
import { useEffect, useMemo, useRef, useState } from 'react'
import { Focus, Maximize2, Minus, Plus, ListFilter } from 'lucide-react'
import type { Preview, Bounds, Profile } from '../api/types'
import { useLang } from '../locales'
import { useApp } from './context'
import { Button, IconButton, KeyValue, Notice } from './ui'
import { usePreviewFacts } from '../features/usePreviewFacts'

export function PreviewSummary({
  report,
  profile,
  concise = false,
}: {
  report: Preview
  profile: Profile
  concise?: boolean
}) {
  const { t, number } = useLang()
  const { size, power, time } = usePreviewFacts(report, profile)
  const basics: [string, string][] = [
    [t('bounds'), size],
    [t('jobProgramTime'), time],
    [t('pwm'), power],
  ]
  const detail: [string, string][] = [
    [t('travel'), number(report.travel, ' mm')],
    [t('mark'), number(report.burn, ' mm')],
    [t('jobProgramFeed'), number(report.maxFeed, ' mm/min', 0)],
  ]
  const help = (
    <small>
      {t('previewInfo')} {t('powerHelp')}
    </small>
  )
  return (
    <>
      <KeyValue items={concise ? basics : [...basics, ...detail]} />
      <Analysis report={report} />
      {concise ? (
        <details>
          <summary>{t('jobDetailsMore')}</summary>
          <KeyValue items={detail} />
          {help}
        </details>
      ) : (
        help
      )}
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
  inspectable = true,
  source,
  highlight,
  sequence,
  frame,
}: {
  report: Preview
  profile: Profile
  completed?: number
  compact?: boolean
  live?: boolean
  inspectable?: boolean
  source?: SourceRecord
  highlight?: { first: number; last: number }
  sequence?: { first: number; last: number }[]
  frame?: number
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
  const [view, setView] = useState<Bounds>(
    compact ? bed : (report.frameBounds ?? report.markBounds ?? report.bounds),
  )
  const [pan, setPan] = useState([0, 0])
  const [zoom, setZoom] = useState(1)
  const [travel, showTravel] = useState(true)
  const [burn, showBurn] = useState(true)
  const [arrows, direction] = useState(false)
  const [layer, selectLayer] = useState(-1)
  const [pointer, read] = useState<number[]>([])
  const [selection, seek] = useState<{ report: Preview; id: number }>()
  const available =
    !compact &&
    inspectable &&
    !!report.trace?.length &&
    report.trace.length === report.segments.length
  const open = available && selection?.report === report
  const visible = useMemo(
    () => (compact ? [] : shownSegments(report.segments, travel, burn, layer, highlight)),
    [compact, report, travel, burn, layer, highlight],
  )
  const labels = useMemo(
    () => (sequence ? cutLabels(report.segments, sequence, layer, travel, burn) : []),
    [sequence, report, layer, travel, burn],
  )
  const cursor = open ? Math.max(0, visible.indexOf(selection.id)) : -1
  const current = visible[cursor] ?? -1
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
    const [a, b, c, d] = report.frameBounds ?? report.markBounds ?? report.bounds
    ctx.strokeStyle = color('muted')
    ctx.setLineDash([5, 5])
    ctx.strokeRect(X(a), Y(d), (c - a) * scale, (d - b) * scale)
    const ink = color('engrave'),
      move = color('travel'),
      done = color('cut')
    let lastStyle = ''
    let at = -1
    for (const [x1, y1, x2, y2, power, , index, l] of report.segments) {
      at++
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
      if (open && current !== -1) {
        ctx.globalAlpha *= at > current ? 0.15 : 0.68
      }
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
    if (frame !== undefined) {
      // The preference affects only this overlay, never the controller command.
      ctx.setLineDash([7, 4])
      ctx.strokeStyle = color(frame > 0 ? 'cut' : 'accent-strong')
      ctx.globalAlpha = 0.85 + frame * 0.0015
      ctx.lineWidth = 2 + frame / 25
      ctx.strokeRect(X(a), Y(d), (c - a) * scale, (d - b) * scale)
    }
    ctx.globalAlpha = 1
    ctx.setLineDash([])
    ctx.lineWidth = 1.5
    const [wx, wy] = report.offset
    ctx.strokeStyle = move
    line(X(wx) - 5, Y(wy), X(wx) + 5, Y(wy))
    line(X(wx), Y(wy) - 5, X(wx), Y(wy) + 5)
    if (current !== -1) {
      const [x0, y0, x1, y1] = report.segments[current]
      const a = X(x0),
        b = Y(y0),
        c = X(x1),
        d = Y(y1)
      ctx.strokeStyle = color('surface')
      ctx.lineWidth = 6
      line(a, b, c, d)
      ctx.strokeStyle = color('focus')
      ctx.lineWidth = 3
      line(a, b, c, d)
      ctx.fillStyle = color('surface')
      ctx.beginPath()
      ctx.arc(c, d, 4.5, 0, Math.PI * 2)
      ctx.fill()
      ctx.stroke()
      ctx.fillStyle = color('muted')
    } else if (!open && x != null && y != null) {
      ctx.strokeStyle = done
      ctx.beginPath()
      ctx.arc(X(x), Y(y), 6, 0, Math.PI * 2)
      ctx.stroke()
      line(X(x) - 10, Y(y), X(x) + 10, Y(y))
      line(X(x), Y(y) - 10, X(x), Y(y) + 10)
    }
    if (labels.length && !open) {
      ctx.font = 'bold 11px Inter,sans-serif'
      ctx.textBaseline = 'middle'
      ctx.lineWidth = 1.5
      const used: [number, number][] = []
      for (const marker of labels) {
        if (highlight && sequence?.[marker.order - 1]?.first !== highlight.first) continue
        const a = X(marker.x),
          b = Y(marker.y)
        if (a < 47 || a > w - 15 || b < 15 || b > h - 38) continue
        // At low zoom keep adjacent labels legible. Selecting an individual
        // step always shows its own marker, even in a dense cluster.
        if (used.length >= 250 || used.some(([u, v]) => Math.hypot(u - a, v - b) < 26)) continue
        used.push([a, b])
        ctx.fillStyle = color('surface')
        ctx.strokeStyle = color('accent-strong')
        ctx.beginPath()
        ctx.arc(a, b, 12, 0, Math.PI * 2)
        ctx.fill()
        ctx.stroke()
        ctx.fillStyle = color('accent-strong')
        ctx.fillText(String(marker.order), a, b + 0.5, 20)
      }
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
    labels,
    sequence,
    frame,
    open,
    current,
    x,
    y,
    theme,
    decimal,
  ])
  function inspect(px: number, py: number, select = false) {
    const id = nearestSegment(report.segments, visible, px, py, 8 / scale, current)
    const s = report.segments[id]
    read(s ? [px, py, s[5], s[4]] : [px, py])
    if (select && s && open) seek({ report, id })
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
          <IconButton
            label={t('fitJob')}
            onClick={() => fit(report.frameBounds ?? report.markBounds ?? report.bounds)}
          >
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
          if (drag.current) return
          drag.current = [e.clientX - pan[0], e.clientY - pan[1], e.clientX, e.clientY, e.pointerId]
          e.currentTarget.setPointerCapture(e.pointerId)
        }}
        onPointerUp={(e) => {
          if (drag.current?.[4] !== e.pointerId) return
          const [, , startX, startY] = drag.current
          drag.current = null
          if (open && Math.hypot(startX - e.clientX, startY - e.clientY) <= 5) {
            const r = e.currentTarget.getBoundingClientRect()
            inspect((e.clientX - r.left - ox) / scale, (oy - e.clientY + r.top) / scale, true)
          }
        }}
        onLostPointerCapture={(e) => {
          if (drag.current?.[4] === e.pointerId) drag.current = null
        }}
        onPointerCancel={(e) => {
          if (drag.current?.[4] === e.pointerId) drag.current = null
        }}
        onPointerMove={(e) => {
          if (compact) return
          if (drag.current) {
            if (drag.current[4] !== e.pointerId) return
            if (!open || Math.hypot(e.clientX - drag.current[2], e.clientY - drag.current[3]) > 5)
              setPan([e.clientX - drag.current[0], e.clientY - drag.current[1]])
          }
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
        <div className="path-readout">
          <small className="mono" aria-label={t('positionReadout')}>
            X {number(pointer[0], '', 2)} · Y {number(pointer[1], '', 2)} mm{' '}
            {pointer.length > 2 && (
              <>
                {' '}
                · {number(pointer[2], ' mm/min', 1)} · {t('pwm')} {decimal(pointer[3])}%
              </>
            )}
          </small>
          {available && (
            <Button
              variant="ghost"
              aria-expanded={open}
              onClick={() => seek(open ? undefined : { report, id: visible[0] ?? -1 })}
            >
              <ListFilter />
              {t('pathOpen')}
            </Button>
          )}
        </div>
      )}
      {open && (
        <PathSteps
          source={source}
          report={report}
          index={current}
          cursor={cursor}
          total={visible.length}
          air={profile.capabilities.air}
          choose={(i) => seek({ report, id: visible[i] })}
          close={() => seek(undefined)}
          center={() => fit(moveBounds(report.segments[current]))}
        />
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
      {report.sampled && (
        <Notice tone="info">
          {!compact && report.segmentCount
            ? t('pathSampled', { shown: report.segments.length, total: report.segmentCount })
            : t('sampled')}
        </Notice>
      )}
    </div>
  )
}
