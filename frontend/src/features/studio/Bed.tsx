import { isQrArtwork } from './qrArtwork'
import { editableLetter } from './lettering'
import { drawingArea, ticks } from './workArea'
import { localPath, objectTransform, sourcePixels } from './drawing'
import { cameraId, useCameras, useFrame } from '../cameras/model'
import { memo, useEffect, useEffectEvent, useLayoutEffect, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import {
  Check,
  Focus,
  Grid2x2,
  Hand,
  LocateFixed,
  Magnet,
  Maximize2,
  Ruler,
  Minus,
  MousePointer2,
  SquareDashedMousePointer,
  Plus,
  Scan,
  Undo2,
} from 'lucide-react'
import { useLang } from '../../locales'
import { useApp } from '../../components/context'
import { request } from '../../api/http'
import { Button, IconButton } from '../../components/ui'
import { bounds, effective, round } from './model'
import { AlignmentLines } from './AlignmentLines'
import type { Region } from './placement'
import { Handles } from './Handles'
import { NodeOverlay } from './NodeOverlay'
import { moveNode, contour } from './nodes'
import type { NodeTool } from './useNodes'
import { frame, preview, rectangle, visibleShapes } from './selection'
import { useCanvas, type View } from './useCanvas'
import type { Design, Shape, Process, Point } from './model'

function PixelImage({ object: o, settings }: { object: Shape; settings: Process }) {
  const { t } = useLang()
  const { canOperate } = useApp()
  const [url, set] = useState('')
  const [issue, fail] = useState(false)
  const { width, height, image } = o
  const { interval, mode, invert, threshold } = settings
  useEffect(() => {
    if (!image) return
    let valid = true,
      src = ''
    const abort = new AbortController()
    const delay = window.setTimeout(async () => {
      try {
        if (canOperate) {
          const response = await request(
            '/studio/pixels',
            'POST',
            {
              image,
              width,
              height,
              settings: {
                speed: 1,
                power: 0,
                operation: 'raster',
                interval,
                mode,
                invert,
                threshold,
              },
            },
            abort.signal,
          )
          const blob = await response.blob()
          if (!valid) return
          src = URL.createObjectURL(blob)
        } else {
          src = sourcePixels(image)
        }
        set(src)
        fail(false)
      } catch {
        if (valid) {
          fail(true)
          set('')
        }
      }
    }, 120)
    return () => {
      valid = false
      abort.abort()
      window.clearTimeout(delay)
      if (src.startsWith('blob:')) URL.revokeObjectURL(src)
    }
  }, [width, height, image, interval, mode, invert, threshold, canOperate])
  return url ? (
    <image
      href={url}
      style={isQrArtwork(o) ? { imageRendering: 'pixelated' } : undefined}
      x="0"
      y="0"
      width="1"
      height="1"
      transform="translate(0 1) scale(1 -1)"
      preserveAspectRatio="none"
      role="img"
      aria-label={t(canOperate ? 'imagePreview' : 'sourceDesign')}
    />
  ) : (
    <g>
      <title>{t(issue ? 'imageIssue' : 'loading')}</title>
      <path
        d="M0 0H1V1H0Z M0 0L1 1M1 0L0 1"
        stroke={issue ? 'var(--red)' : 'var(--muted)'}
        fill="var(--panel)"
        vectorEffect="non-scaling-stroke"
      />
    </g>
  )
}

// Place unpainted hit areas below all visible strokes and pixels. An outline
// underneath a larger blank must remain directly selectable, even on touch.
// Let the SVG engine use the same transformed contour as the visible object.
const InteriorHits = memo(function InteriorHits({ project }: { project: Design }) {
  const shapes = visibleShapes(project)
    .filter((o) => o.kind === 'rect' || o.kind === 'ellipse' || o.kind === 'polygon')
    .sort((a, b) => b.width * b.height - a.width * a.height)
  return (
    <g fill="none" stroke="none" pointerEvents="fill" aria-hidden="true" cursor="move">
      {shapes.map((o) => (
        <path key={o.id} data-interior={o.id} transform={objectTransform(o)} d={localPath(o)} />
      ))}
    </g>
  )
})

const ObjectView = memo(function ObjectView({
  object: o,
  settings,
  selected,
}: {
  object: Shape
  settings: Process
  selected: boolean
}) {
  const color = settings.operation === 'cut' ? 'var(--cut)' : 'var(--engrave)'
  const fill = settings.operation === 'fill'
  const path = localPath(o)
  return (
    <g transform={objectTransform(o)} data-object={o.id} className="design-shape">
      <title>{o.kind === 'text' ? o.text : o.name}</title>
      {o.image ? (
        <PixelImage object={o} settings={settings} />
      ) : (
        <>
          <path
            fill={selected || fill ? 'transparent' : 'none'}
            stroke="transparent"
            strokeWidth="10"
            vectorEffect="non-scaling-stroke"
            d={path}
          />
          <path
            fill={fill ? color : 'none'}
            fillRule="evenodd"
            fillOpacity=".55"
            stroke={color}
            strokeWidth={selected ? 2 : 1.55}
            strokeLinejoin="round"
            vectorEffect="non-scaling-stroke"
            d={path}
          />
        </>
      )}
      {selected && (
        <rect
          width="1"
          height="1"
          fill="var(--focus)"
          fillOpacity=".055"
          stroke="var(--focus)"
          strokeDasharray="5 3"
          vectorEffect="non-scaling-stroke"
        />
      )}
    </g>
  )
})
interface Props {
  focusRequest?: 'import' | 'edit'
  focused: () => void
  alignment?: { stamp: string; area?: Region }
  headOpen: boolean
  headToggle?: () => void
  project: Design
  editSheet?: () => void
  editArtwork?: (object: Shape) => void
  nodes: NodeTool
  change: (p: Design) => void
  selected: string[]
  locked: boolean
  select: (keys: string[]) => void
  path: Point[] | null
  draw: (points: Point[] | null) => void
  children: ReactNode
  start?: ReactNode
}
export function Bed({
  project: p,
  focusRequest,
  focused,
  alignment,
  headOpen,
  headToggle,
  editSheet,
  editArtwork,
  nodes,
  change,
  selected,
  select,
  path,
  draw,
  children,
  start,
  locked,
}: Props) {
  const { t, number, decimal } = useLang()
  const {
    status: { machine: m },
    canOperate,
    online,
    notify,
  } = useApp()
  const cameras = useCameras().filter(
    (c) =>
      c.enabled && c.calibrated && c.profile === m.profileId && c.profileRevision === m.revision,
  )
  const [camera, pick] = useState('')
  const [opacity, fade] = useState(0.4)
  const source = cameras.find((c) => cameraId(c) === camera)
  const { picture, error } = useFrame(source, true, online && !!m.offset)
  const { w, h, minX, minY, maxX, maxY, known, planning } = drawingArea(m, online)
  const shifted = known && (minX !== 0 || minY !== 0)
  const margin = Math.max(w, h) * 0.085
  const bed = { x: minX - margin, y: minY - margin, width: w + margin * 2, height: h + margin * 2 }
  const [view, setView] = useState<View>()
  const v = view ?? bed
  const [usingHand, hand] = useState(false)
  const pan = headOpen || usingHand
  const [grid, toggleGrid] = useState(true)
  const [multiple, extend] = useState(false)
  const svg = useRef<SVGSVGElement>(null)
  const [size, resize] = useState([700, 600])
  useEffect(() => {
    const observer = new ResizeObserver(([e]) =>
      resize([e.contentRect.width, e.contentRect.height]),
    )
    observer.observe(svg.current!)
    return () => observer.disconnect()
  }, [])
  const pixel = Math.max(v.width / Math.max(1, size[0]), v.height / Math.max(1, size[1]))
  const units = p.unit === 'in' ? 25.4 : 1
  const visible = p.layers.filter((l) => l.visible)
  const objects = p.objects.filter((o) => visible.some((l) => l.id === o.layer))
  const marked = objects.filter((o) => selected.includes(o.id))
  const { pointer, drag, zoom, events } = useCanvas({
    project: p,
    alignment,
    nodes,
    change,
    select,
    selected,
    path,
    draw,
    objects,
    pan,
    multiple,
    editable: canOperate && !headOpen,
    pixel,
    view: v,
    bedWidth: bed.width,
    setView,
    svg,
    invalid: () => notify(t('studioChangeLimit'), true),
  })
  const gesture = drag?.mode === 'move' || drag?.mode === 'handle' ? drag : undefined
  const transform = gesture?.transform
  const touch = drag?.mode === 'vertex' && drag.source === p ? drag : undefined
  const cursor = touch?.cursor ?? nodes.cursor
  const edited =
    nodes.shape &&
    (touch?.target ? moveNode(nodes.shape, cursor, touch.target, true)?.shape : nodes.shape)
  const focusNode = () => {
    if (!edited) return
    const [x, y] = contour(edited, cursor).position
    const width = Math.max(
      0.5,
      Math.min(v.width, Math.max(4, Math.min(50, edited.width, edited.height))),
    )
    const height = (width * v.height) / v.width
    setView({ x: x - width / 2, y: y - height / 2, width, height })
  }
  const visibleFrame = transform?.to ?? (marked.length ? frame(marked) : undefined)
  const marquee =
    drag?.mode === 'select' && drag.opposite ? rectangle(drag.at, drag.opposite) : undefined
  function fit() {
    // Also leave room for the local handles of a rotated single shape.
    const b = bounds(
      marked.length === 1 ? [{ ...marked[0], kind: 'rect' }] : marked.length ? marked : objects,
    )
    const short = Math.max(
      150,
      Math.min(svg.current?.clientWidth || size[0], svg.current?.clientHeight || size[1]),
    )
    const gap = Math.max(0.25, Math.max(b.width, b.height) * Math.max(0.15, 49 / (short - 98)))
    setView({
      x: b.minX - gap,
      y: b.minY - gap,
      width: b.width + gap * 2,
      height: b.height + gap * 2,
    })
  }
  const revealArtwork = useEffectEvent(() => {
    // Change the view only. Keep the requested file dimensions and work origin.
    const selectedArt = marked.length ? marked : objects
    if (selectedArt.length) {
      const b = bounds(selectedArt)
      const outside =
        b.minX < v.x || b.minY < v.y || b.maxX > v.x + v.width || b.maxY > v.y + v.height
      const tiny =
        marked.length === p.objects.length && Math.max(b.width / v.width, b.height / v.height) < 0.3
      if ((focusRequest === 'import' && tiny) || ((view || focusRequest === 'import') && outside))
        fit()
    }
    focused()
  })
  useLayoutEffect(() => {
    if (focusRequest) revealArtwork()
  }, [focusRequest])
  useEffect(() => {
    const node = svg.current!
    const prevent = (e: globalThis.WheelEvent) => e.preventDefault()
    node.addEventListener('wheel', prevent, { passive: false })
    return () => node.removeEventListener('wheel', prevent)
  }, [])
  const step = p.grid * Math.max(1, Math.ceil((pixel * 6) / p.grid))
  const last = path?.at(-1)
  const nextSegment = pointer && last && (pointer[0] !== last[0] || pointer[1] !== last[1])
  const from = nextSegment ? last : path?.at(-2)
  const to = nextSegment ? pointer : last
  const segment = from && to ? [to[0] - from[0], to[1] - from[1]] : null
  const tickUnit = 10 ** Math.floor(Math.log10((64 * pixel) / units))
  const tick =
    ([1, 2, 5, 10].find((i) => i * tickUnit >= (56 * pixel) / units) ?? 10) * tickUnit * units
  const padX = (pixel * size[0] - v.width) / 2,
    padY = (pixel * size[1] - v.height) / 2
  const figure = (
    <svg
      ref={svg}
      aria-label={t('canvas')}
      role="img"
      className={'design-bed ' + (pan ? 'pan' : path ? 'drawing' : '')}
      viewBox={[v.x, -v.y - v.height, v.width, v.height].join(' ')}
      {...events}
      onDoubleClick={(event) => {
        if (
          !editArtwork ||
          !canOperate ||
          event.button !== 0 ||
          pan ||
          multiple ||
          path ||
          nodes.shape ||
          drag ||
          event.shiftKey ||
          event.metaKey ||
          event.ctrlKey ||
          event.altKey
        )
          return
        // Pointer capture sends the click to the canvas. Hit-test once after
        // release so a tap on empty space never edits the current selection.
        const target = document
          .elementFromPoint(event.clientX, event.clientY)
          ?.closest('[data-object]')
        if (!target || !event.currentTarget.contains(target)) return
        const id = target.getAttribute('data-object') ?? ''
        const direct = objects.find((o) => o.id === id)
        const candidate = direct && isQrArtwork(direct) ? direct : editableLetter(objects, id)
        if (candidate) editArtwork(candidate)
      }}
    >
      <defs>
        <pattern id="grid" width={step} height={step} patternUnits="userSpaceOnUse">
          <path
            d={'M0 ' + step + 'V0H' + step}
            fill="none"
            stroke="var(--grid)"
            strokeWidth={pixel * 1.35}
          />
        </pattern>
        <pattern id="major" width={step * 5} height={step * 5} patternUnits="userSpaceOnUse">
          <path
            d={'M0 ' + step * 5 + 'V0H' + step * 5}
            fill="none"
            stroke="var(--border)"
            strokeWidth={pixel * 1.75}
          />
        </pattern>
      </defs>
      <rect
        className="work-surface"
        x={minX}
        y={-maxY}
        width={w}
        height={h}
        fill="var(--surface)"
        stroke="var(--border)"
        strokeWidth={pixel * 1.2}
        strokeDasharray={known ? undefined : 5 * pixel}
      />
      {picture && source && known && (
        <image
          role="img"
          aria-label={t('cameraOverlay')}
          x={minX}
          y={-maxY}
          width={w}
          height={h}
          href={picture.src}
          opacity={opacity}
          preserveAspectRatio="none"
          pointerEvents="none"
        />
      )}
      {grid && (
        <>
          <rect x={minX} y={-maxY} width={w} height={h} fill="url(#grid)" />
          <rect x={minX} y={-maxY} width={w} height={h} fill="url(#major)" />
        </>
      )}
      <g
        fontSize={pixel * 11.5}
        stroke="var(--surface)"
        paintOrder="stroke"
        strokeWidth={pixel * 3}
        fill="var(--muted)"
        textAnchor="middle"
      >
        {ticks(v.x - padX + 45 * pixel, v.width + 2 * padX - 65 * pixel, tick, minX, maxX).map(
          (x) => (
            <text key={x} x={x} y={Math.min(-minY + 17 * pixel, -v.y + padY - 4 * pixel)}>
              {decimal(round(x / units))}
            </text>
          ),
        )}
        {ticks(v.y - padY + 24 * pixel, v.height + 2 * padY - 35 * pixel, tick, minY, maxY).map(
          (y) => (
            <text
              key={y}
              x={Math.max(minX - 8 * pixel, v.x - padX + 32 * pixel)}
              textAnchor="end"
              y={-y + pixel * 3}
            >
              {decimal(round(y / units))}
            </text>
          ),
        )}
      </g>
      <g transform="scale(1 -1)">
        {p.sheet && (
          <g className="material-area" pointerEvents="none">
            <title>{t('sheetOnBed')}</title>
            <rect width={p.sheet.width} height={p.sheet.height} />
            {p.sheet.margin > 0 && (
              <rect
                className="material-inset"
                x={p.sheet.margin}
                y={p.sheet.margin}
                width={p.sheet.width - p.sheet.margin * 2}
                height={p.sheet.height - p.sheet.margin * 2}
              />
            )}
          </g>
        )}
        {p.guides.map((g, i) => (
          <line
            key={i}
            x1={g.axis === 'X' ? g.position : minX}
            x2={g.axis === 'X' ? g.position : maxX}
            y1={g.axis === 'Y' ? g.position : minY}
            y2={g.axis === 'Y' ? g.position : maxY}
            stroke="var(--focus)"
            strokeDasharray="6 3"
            vectorEffect="non-scaling-stroke"
          />
        ))}
        {!pan && !multiple && !path && !nodes.shape && <InteriorHits project={p} />}
        {visible.map((l) => (
          <g key={l.id}>
            {objects
              .filter((o) => o.layer === l.id)
              .map((o) => (
                <g
                  key={o.id}
                  transform={transform && gesture?.ids.has(o.id) ? preview(transform) : undefined}
                >
                  <ObjectView
                    object={edited?.id === o.id ? edited : o}
                    selected={selected.includes(o.id)}
                    settings={effective(o, l)}
                  />
                </g>
              ))}
          </g>
        ))}
        {path && (
          <g>
            <polyline
              points={[...path, ...(pointer ? [pointer] : [])].map((pt) => pt.join(',')).join(' ')}
              fill="none"
              stroke="var(--focus)"
              strokeWidth={pixel * 1.5}
            />
            {path.map(([x, y], i) => (
              <circle key={i} cx={x} cy={y} r={pixel * 3} fill="var(--focus)" />
            ))}
          </g>
        )}
        {shifted && (
          <g
            className="machine-zero"
            transform={'translate(' + minX + ' ' + minY + ') scale(' + pixel + ')'}
            pointerEvents="none"
          >
            <title>{t('studioMachineZero')}</title>
            <path d="M0 0 H10 L0 10Z" fill="var(--text)" />
          </g>
        )}
        <path
          d={'M0 ' + pixel * 12 + 'V0H' + pixel * 12}
          fill="none"
          stroke="var(--accent)"
          strokeWidth={pixel * 2}
        >
          <title>{t('studioDesignZero')}</title>
        </path>
        {online && m.work && (
          <g
            pointerEvents="none"
            transform={'translate(' + m.work[0] + ' ' + m.work[1] + ') scale(' + pixel + ')'}
            fill="none"
            stroke="var(--red)"
            strokeWidth="1.5"
          >
            <title>{t('workPosition')}</title>
            <circle r="6" />
            <path d="M-10 0H10 M0 -10V10" />
          </g>
        )}
        {edited && !pan && (
          <NodeOverlay
            object={edited}
            cursor={cursor}
            pixel={pixel}
            view={{
              x: v.x - padX,
              y: v.y - padY,
              width: v.width + 2 * padX,
              height: v.height + 2 * padY,
            }}
          />
        )}
        {!edited && visibleFrame && !pan && !path && canOperate && !marquee && (
          <Handles
            frame={visibleFrame}
            single={marked.length === 1}
            pixel={pixel}
            locked={locked}
          />
        )}
        {drag?.mode === 'move' &&
          drag.references &&
          drag.motion &&
          drag.stamp === alignment?.stamp && (
            <AlignmentLines basis={drag.references} move={drag.motion} pixel={pixel} />
          )}
        {marquee && (
          <rect
            className="studio-marquee"
            {...marquee}
            fill="var(--accent)"
            fillOpacity=".08"
            stroke="var(--accent-strong)"
            strokeDasharray="5 3"
            strokeWidth="1.5"
            vectorEffect="non-scaling-stroke"
            pointerEvents="none"
          />
        )}
      </g>
    </svg>
  )
  return (
    <div className="drawing-area">
      {headOpen ? (
        <div className="drawing-tools" role="group" aria-label={t('studioHead')}>
          <IconButton label={t('headExitView')} onClick={headToggle}>
            <MousePointer2 />
          </IconButton>
          <IconButton
            label={t('headCenter')}
            disabled={!m.work}
            onClick={() => {
              if (!m.work) return
              setView({ ...v, x: m.work[0] - v.width / 2, y: m.work[1] - v.height / 2 })
            }}
          >
            <LocateFixed />
          </IconButton>
          <IconButton label={t('showGrid')} aria-pressed={grid} onClick={() => toggleGrid(!grid)}>
            <Grid2x2 />
          </IconButton>
        </div>
      ) : (
        <div className="drawing-tools" role="group" aria-label={t('draw')}>
          <IconButton
            label={t('pointer')}
            disabled={!!path?.length}
            aria-pressed={!pan && !path && !multiple && !edited}
            onClick={() => {
              hand(false)
              extend(false)
              nodes.exit()
              draw(null)
            }}
          >
            <MousePointer2 />
          </IconButton>
          <IconButton
            label={t('studioMultiple')}
            disabled={!!path?.length}
            title={t('studioSelectMore')}
            aria-pressed={multiple && !pan && !path && !edited}
            onClick={() => {
              nodes.exit()
              extend(!multiple || pan || !!path || !!edited)
              hand(false)
              draw(null)
            }}
          >
            <SquareDashedMousePointer />
          </IconButton>
          <IconButton label={t('pan')} aria-pressed={pan} onClick={() => hand(!pan)}>
            <Hand />
          </IconButton>
          {canOperate && (
            <div
              className="tool-set"
              onClick={() => {
                hand(false)
                nodes.exit()
              }}
            >
              {children}
            </div>
          )}
          <IconButton label={t('showGrid')} aria-pressed={grid} onClick={() => toggleGrid(!grid)}>
            <Grid2x2 />
          </IconButton>
          {canOperate && (
            <IconButton
              label={t('snapTip')}
              aria-pressed={p.snap}
              onClick={() => change({ ...p, snap: !p.snap })}
            >
              <Magnet />
            </IconButton>
          )}
        </div>
      )}
      <div className="drawing-center">
        {cameras.length > 0 && known && (
          <div className="camera-overlay row">
            <select
              aria-label={t('cameraOverlay')}
              value={source ? camera : ''}
              onChange={(e) => pick(e.target.value)}
            >
              <option value="">
                {t('cameraOverlay')} · {t('off')}
              </option>
              {cameras.map((c) => (
                <option key={c.id} value={cameraId(c)}>
                  {c.name}
                  {c.provider === 'chart' ? ' · ' + t('cameraChart') : ''}
                </option>
              ))}
            </select>
            {source && (
              <>
                <input
                  aria-label={t('cameraOpacity')}
                  type="range"
                  min={0}
                  max={1}
                  step={0.05}
                  value={opacity}
                  onChange={(e) => fade(+e.target.value)}
                />
                {error && <small role="alert">{t('cameraStale')}</small>}
              </>
            )}
          </div>
        )}
        <div className="drawing-viewport">
          {figure}
          {transform && (
            <output className="studio-dimensions mono">
              {gesture?.mode === 'move' && gesture.motion ? (
                <>
                  <span className={gesture.motion.x ? 'matched' : undefined}>
                    ΔX {number(gesture.motion.delta[0] / units, '', 3)}
                  </span>
                  {' · '}
                  <span className={gesture.motion.y ? 'matched' : undefined}>
                    ΔY {number(gesture.motion.delta[1] / units, '', 3)}
                  </span>{' '}
                  {p.unit}
                </>
              ) : (
                <>
                  {number(transform.to.width / units, '', 3)} ×{' '}
                  {number(transform.to.height / units, '', 3)} {p.unit} ·{' '}
                  {number(transform.to.angle, '', 1)}°
                </>
              )}
            </output>
          )}
          {!headOpen &&
            !objects.length &&
            !path &&
            !view &&
            !pan &&
            !multiple &&
            !source &&
            (!p.objects.length && !p.sheet && start ? (
              start
            ) : (
              <span className="canvas-message">
                {t(p.objects.length ? 'startHidden' : 'studioHint')}
              </span>
            ))}
        </div>
        {edited && (
          <div className="path-menu row node-menu">
            <span>
              {t('nodesStatus', {
                path: cursor.path + 1,
                paths: edited.paths.length,
                index: cursor.index + 1,
                count: contour(edited, cursor).count,
              })}
            </span>
            <IconButton label={t('nodesJump')} onClick={focusNode}>
              <Focus />
            </IconButton>
            <IconButton label={t('nodesEnd')} onClick={nodes.exit}>
              <Check />
            </IconButton>
          </div>
        )}
        {path && (
          <div className="path-menu row">
            <span>
              {segment ? (
                <span className="mono">
                  {number(Math.hypot(segment[0], segment[1]) / units, '', 3)} {p.unit} ·{' '}
                  {number((Math.atan2(segment[1], segment[0]) * 180) / Math.PI, '', 1)}°
                </span>
              ) : (
                t('pathHint')
              )}
            </span>
            <IconButton
              label={t('penUndo')}
              disabled={!path.length}
              onClick={() => draw(path.slice(0, -1))}
            >
              <Undo2 />
            </IconButton>
          </div>
        )}
      </div>
      <div className="zoom-row row">
        {p.sheet && (
          <div className="row sheet-line">
            <Button
              variant="ghost"
              disabled={!editSheet}
              title={t('sheetAdjust')}
              onClick={editSheet}
            >
              <Ruler />
              {t('placeStock')} · {decimal(round(p.sheet.width / units))} ×{' '}
              {decimal(round(p.sheet.height / units))} {p.unit}
              <span className="visually-hidden">{t('sheetAdjust')}</span>
            </Button>
            <IconButton
              label={t('sheetFit')}
              onClick={() => {
                if (!p.sheet) return
                const gap = Math.max(0.5, Math.max(p.sheet.width, p.sheet.height) * 0.095)
                setView({
                  x: -gap,
                  y: -gap,
                  width: p.sheet.width + gap * 2,
                  height: p.sheet.height + gap * 2,
                })
              }}
            >
              <Scan />
            </IconButton>
          </div>
        )}
        {shifted && (
          <small className="bed-limits mono">
            <span>{t('studioBedWork')}</span>{' '}
            <span>
              X {decimal(round(minX / units))} … {decimal(round(maxX / units))} · Y{' '}
              {decimal(round(minY / units))} … {decimal(round(maxY / units))} {p.unit}
            </span>
          </small>
        )}
        <small className="grow mono">
          {pointer
            ? 'X ' +
              number(pointer[0] / units, '', 2) +
              '  Y ' +
              number(pointer[1] / units, '', 2) +
              ' ' +
              p.unit
            : known || planning
              ? decimal(round(w / units)) + ' × ' + decimal(round(h / units)) + ' ' + p.unit
              : t('studioNominal')}
        </small>
        {headToggle && (
          <Button
            className="head-toggle"
            aria-label={t('studioHead')}
            title={t('studioHead')}
            aria-expanded={headOpen}
            onClick={headToggle}
          >
            <LocateFixed /> <span>{t('headEntry')}</span>
          </Button>
        )}
        <IconButton label={t('zoomOut')} onClick={() => zoom(1.25)}>
          <Minus />
        </IconButton>
        <small>
          {Math.round(
            (100 * Math.max(bed.width / Math.max(1, size[0]), bed.height / Math.max(1, size[1]))) /
              pixel,
          )}
          %
        </small>
        <IconButton label={t('zoomIn')} onClick={() => zoom(0.8)}>
          <Plus />
        </IconButton>
        <IconButton label={t('fitBed')} onClick={() => setView(undefined)}>
          <Maximize2 />
        </IconButton>
        <IconButton
          label={t(marked.length ? 'fitSelection' : 'fitArt')}
          disabled={!objects.length}
          onClick={fit}
        >
          {marked.length ? <Focus /> : <Scan />}
        </IconButton>
      </div>
    </div>
  )
}
