import { useEffect, useState, useRef } from 'react'
import {
  CopyPlus,
  Circle,
  FileCode2,
  Frame,
  PanelRightOpen,
  PanelRightClose,
  FolderOpen,
  Hexagon,
  Minus,
  PenTool,
  Redo2,
  Ruler,
  Save,
  Square,
  Type,
  Undo2,
  Upload,
} from 'lucide-react'
import { api, ApiError, jsonFile, post } from '../api/http'
import type { Entry, Asset } from '../api/types'
import { readyForWork } from '../features/usb/review'
import { useApp } from '../components/context'
import { Button, Field, FileButton, IconButton, Modal, Notice } from '../components/ui'
import { useLang } from '../locales'
import { PdfImport } from '../features/studio/PdfImport'
import { initialPosition, workArea } from '../features/studio/workArea'
import { visibleShapes } from '../features/studio/selection'
import { TargetCopy } from '../features/studio/TargetCopy'
import { fitsMachine, selectedBinding } from '../features/studio/target'
import { Bed } from '../features/studio/Bed'
import { useNodes } from '../features/studio/useNodes'
import { DecimalScope, useDecimalErrors } from '../components/decimalScope'
import { Inspector } from '../features/studio/Inspector'
import { usePresets } from '../features/studio/usePresets'
import { RecipeEditor } from '../features/studio/RecipeEditor'
import { GridSettings } from '../features/studio/GridSettings'
import { Review } from '../features/studio/Review'
import {
  duplicate,
  id,
  importShape,
  localizePath,
  makeShape,
  moveSelection,
  newDesign,
  newLayer,
  newRecipe,
  round,
  snapshot,
  withinProjectLimits,
} from '../features/studio/model'
import type { Design, Imported, Kind, Point, Recipe, Shape } from '../features/studio/model'

type Draft = { project: Design; revision?: number }
type EditorInitial = { project: Design; row?: Entry<Design>; dirty: boolean }
type TextValue = { text: string; object?: Shape }
const validName = (s: string) => !!s.trim() && !s.includes('/') && !s.includes('\\')
const keyValid = (key: string) => /^[a-zA-Z0-9_-]+$/.test(key)
async function importFile(source: File | string, unit: string) {
  if (typeof source === 'string') {
    if (!keyValid(source)) throw new ApiError('invalid')
    const row = await api<Asset>('/files/' + source)
    if (!row || row.kind !== 'design') throw new ApiError('compiled')
    return {
      data: await api<Imported>('/studio/assets/' + source + '?unit=' + unit),
      name: row.name,
    }
  }
  const body = new FormData()
  body.append('file', source)
  body.append('unit', unit)
  return { data: await post<Imported>('/studio/import', body), name: source.name }
}
export default function Studio() {
  const { t } = useLang()
  const {
    action,
    user,
    canOperate,
    notify,
    navigate,
    status: { machine: m },
  } = useApp()
  const [initial, show] = useState<EditorInitial>()
  const [error, failed] = useState(false)
  const [unit, choose] = useState<string>()
  const key = location.hash.split('/')[2],
    asset = location.hash.split('/')[3]
  const [profile] = useState(() => ({ key: m.profileId, binding: selectedBinding(m) }))
  const stored = 'studio.' + user.id + '.' + (key === 'asset' ? 'asset.' + asset : key || 'new')
  useEffect(() => {
    let alive = true
    void action(async () => {
      let project: Design = { ...newDesign(t, profile.key), machineBinding: profile.binding }
      let row: Entry<Design> | undefined
      if (key && key !== 'new' && key !== 'asset') {
        if (!keyValid(key)) throw new ApiError('invalid')
        row = await api('/projects/' + key)
        project = row!.data
      }
      if (!alive) return
      const draft = canOperate ? sessionStorage.getItem(stored) : null
      if (draft) {
        const value = JSON.parse(draft) as Draft
        if (confirm(t('confirmDraft'))) {
          if (row && row.revision !== value.revision) {
            notify(t('draftOutdated'), true)
            row = undefined
          } else notify(t('recovered'))
          show({ project: value.project, dirty: true, row })
          return
        }
        sessionStorage.removeItem(stored)
      }
      if (key === 'asset' && asset) {
        try {
          const { data, name } = await importFile(asset, unit ?? '')
          if (!alive) return
          project = importShape(
            { ...project, name: name.slice(0, 96) },
            project.layers[0],
            data,
            name,
            t,
          ).project
        } catch (e) {
          if (e instanceof ApiError && e.code === 'dxfUnits' && unit == null) {
            choose('')
            return
          }
          if (e instanceof ApiError && e.code === 'dxfUnits' && unit === '') return
          throw e
        }
      }
      if (alive) show({ project, row, dirty: key === 'asset' })
    }).then((ok) => {
      if (alive && !ok) failed(true)
    })
    return () => {
      alive = false
    }
  }, [action, t, key, asset, unit, stored, profile, canOperate, notify])
  return initial ? (
    <Editor initial={initial} stored={stored} />
  ) : unit === '' ? (
    <Units close={() => navigate('files')} select={choose} />
  ) : error ? (
    <div className="blank">
      <Notice tone="error">{t('failProject')}</Notice>
      <Button onClick={() => navigate('projects')}>{t('projects')}</Button>
    </div>
  ) : (
    <p>{t('loading')}</p>
  )
}

function Units({ close, select }: { close: () => void; select: (unit: string) => void }) {
  const { t } = useLang()
  return (
    <Modal title={t('dxfUnit')} close={close}>
      <p>{t('error.dxfUnits')}</p>
      <div className="row">
        {['mm', 'in'].map((v) => (
          <Button key={v} onClick={() => select(v)}>
            {v}
          </Button>
        ))}
      </div>
    </Modal>
  )
}

function Editor({ initial, stored }: { initial: EditorInitial; stored: string }) {
  const { t } = useLang()
  const {
    status: { machine: m },
    action,
    canOperate,
    notify,
    navigate,
    online,
  } = useApp()
  const [project, set] = useState(initial.project)
  const [row, record] = useState(initial.row)
  const [saved, mark] = useState(initial.dirty ? undefined : initial.project)
  const dirty = project !== saved
  const [past, before] = useState<Design[]>([])
  const [future, after] = useState<Design[]>([])
  const clipboard = useRef<{ objects: Shape[]; machine: string; step: number } | undefined>(
    undefined,
  )
  const [locked, lock] = useState(false)
  const [selected, choose] = useState<string[]>([])
  const [active, setLayer] = useState(project.layers[0].id)
  const [tab, show] = useState('layers')
  const [path, draw] = useState<Point[] | null>(null)
  const { rows: recipes, reload } = usePresets()
  const [recipe, savePreset] = useState<Recipe>()
  const [text, write] = useState<TextValue>()
  const [grid, configure] = useState(false)
  const errors = useDecimalErrors()
  const [transfer, adapt] = useState(false)
  const [review, preview] = useState<'program' | 'frame' | null>(null)
  const [focusMode, focusCanvas] = useState(false)
  const [busy, wait] = useState(false)
  const [dxf, units] = useState<File>()
  const [pdf, documentFile] = useState<File>()
  const layer = project.layers.find((l) => l.id === active) ?? project.layers[0]
  const objects = project.objects.filter((o) => selected.includes(o.id))
  useEffect(() => {
    if (!canOperate) return
    try {
      if (dirty)
        sessionStorage.setItem(stored, JSON.stringify({ revision: row?.revision, project }))
      else sessionStorage.removeItem(stored)
    } catch {
      notify(t('error.unsaved'), true)
    }
  }, [dirty, project, stored, row, canOperate, notify, t])
  function change(p: Design) {
    if (!canOperate || review) return false
    if (p.objects !== project.objects && !withinProjectLimits(p)) {
      notify(t('studioChangeLimit'), true)
      return false
    }
    before(snapshot(past, project))
    set(p)
    after([])
    return true
  }
  function history(redo: boolean) {
    const source = redo ? future : past
    if (!source.length || !canOperate) return
    if (redo) {
      after(future.slice(0, -1))
      before(snapshot(past, project))
    } else {
      before(past.slice(0, -1))
      after(snapshot(future, project))
    }
    const previous = source[source.length - 1]
    set(previous)
    if (
      !nodes.shape ||
      !previous.objects.some((o) => o.id === nodes.shape?.id && o.kind === 'path')
    ) {
      nodes.exit()
      choose([])
    }
    draw(null)
  }
  const select = (keys: string[]) => {
    choose(keys)
    const last = project.objects.find((o) => o.id === keys[keys.length - 1])
    if (last) {
      setLayer(last.layer)
      show('objects')
    }
  }
  const nodes = useNodes(project, objects, change, select, !path && tab === 'objects')
  function addLayer() {
    if (project.layers.length >= 64) {
      notify(t('error.limit'), true)
      return
    }
    const l = newLayer(t('layer') + ' ' + (project.layers.length + 1))
    change({ ...project, layers: [...project.layers, l] })
    setLayer(l.id)
    choose([])
    show('layers')
  }
  function add(kind: Kind, patch: Partial<Shape> = {}) {
    const label = t(kind === 'line' ? 'lineShape' : kind)
    const area = workArea(m, online)
    const width = Math.min(80, (m.profile.width ?? 400) * 0.5)
    const height = Math.min(50, (m.profile.height ?? 400) * 0.5)
    const target =
      layer[layer.process].operation === 'raster'
        ? newLayer(t('layer') + ' ' + (project.layers.length + 1))
        : layer
    const shape = makeShape(
      kind,
      label + ' ' + (1 + project.objects.filter((o) => o.kind === kind).length),
      target.id,
      0,
      0,
    )
    const w = patch.width ?? Math.min(width, shape.width),
      h = patch.height ?? Math.min(height, shape.height)
    const o = {
      ...shape,
      width: w,
      height: h,
      ...initialPosition(area, w, h, project.objects.length),
      ...patch,
    }
    const layers =
      target === layer
        ? project.layers.map((l) => (l === layer ? { ...l, visible: true } : l))
        : [...project.layers, target]
    if (!change({ ...project, layers, objects: [...project.objects, o] })) return
    draw(null)
    setLayer(target.id)
    choose([o.id])
    show('objects')
  }
  function clone(source: Shape[] = objects, step = 1) {
    if (!source.length) return false
    const copies = duplicate(source, project.grid * step)
    if (!change({ ...project, objects: [...project.objects, ...copies] })) return false
    choose(copies.map((o) => o.id))
    setLayer(copies[copies.length - 1].layer)
    show('objects')
    return true
  }
  function paste() {
    const buffer = clipboard.current
    if (!buffer) return
    if (
      buffer.machine !== project.machineId ||
      buffer.objects.some((o) => !project.layers.find((l) => l.id === o.layer)?.visible)
    ) {
      notify(t('studioPasteRemoved'), true)
      return
    }
    if (clone(buffer.objects, buffer.step)) buffer.step++
  }
  function group(undo = false) {
    if (!objects.length || (!undo && objects.length < 2)) return
    const group = undo ? null : id()
    change({
      ...project,
      objects: project.objects.map((o) => (selected.includes(o.id) ? { ...o, group } : o)),
    })
  }
  function remove() {
    if (!objects.length) return
    change({ ...project, objects: project.objects.filter((o) => !selected.includes(o.id)) })
    choose([])
  }
  async function exclusive(work: () => Promise<void>, message?: string) {
    if (busy || !canOperate) return
    wait(true)
    await action(work, message)
    wait(false)
  }
  async function save(copy = false) {
    if (errors.invalid) {
      errors.focus()
      return
    }
    await exclusive(async () => {
      const updating = row && !copy
      const value = await api<Entry<Design>>(
        updating ? '/projects/' + row.id + '?revision=' + row.revision : '/projects',
        updating ? 'PUT' : 'POST',
        project,
      )
      if (!updating) {
        sessionStorage.removeItem(stored)
        navigate('workspace/' + value.id)
      } else {
        record(value)
        mark(project)
      }
    }, t('saved'))
  }
  function addShape(data: Imported, name: string, interval?: number) {
    const result = importShape(project, layer, data, name, t)
    if (interval !== undefined && data.kind === 'image') {
      const created = result.project.layers.find((l) => l.id === result.object.layer)!
      created.engrave.interval = interval
    }
    if (!change(result.project)) return
    choose([result.object.id])
    setLayer(result.object.layer)
    show('objects')
    documentFile(undefined)
    units(undefined)
  }
  async function upload(file: File, unit = '') {
    if (file.name.toLowerCase().endsWith('.pdf')) {
      documentFile(file)
      return
    }
    await exclusive(async () => {
      try {
        const { data, name } = await importFile(file, unit)
        addShape(data, name)
      } catch (e) {
        if (e instanceof ApiError && e.code === 'dxfUnits' && !unit) {
          units(file)
          return
        }
        throw e
      }
    })
  }
  function outline() {
    if (!text) return
    void exclusive(async () => {
      const result = await post<{ paths: Point[][]; ratio: number }>('/studio/text', {
        text: text.text,
      })
      const o = text.object
      const height = o?.height ?? Math.min(22, ((m.profile.width ?? 400) * 0.6) / result.ratio)
      const patch = {
        height,
        width: round(height * result.ratio),
        paths: result.paths,
        text: text.text,
      }
      if (o)
        change({
          ...project,
          objects: project.objects.map((it) => (it === o ? { ...o, ...patch } : it)),
        })
      else add('text', patch)
      write(undefined)
    })
  }
  useEffect(() => {
    function shortcut(e: KeyboardEvent) {
      if (
        !canOperate ||
        busy ||
        document.querySelector('dialog[open]') ||
        (e.target as Element).closest('input,textarea,select,[contenteditable]')
      )
        return
      const cmd = e.metaKey || e.ctrlKey,
        key = e.key.toLowerCase()
      if (cmd && key === 's') void save()
      else if (cmd && (key === 'z' || key === 'y')) history(e.shiftKey || key === 'y')
      else if (nodes.active && !cmd) {
        if (key === 'escape') nodes.exit()
        else if (errors.invalid) return
        else if (key === 'delete' || key === 'backspace') nodes.perform('delete')
        else if (key === 'insert') nodes.perform('insert')
        else if (key.startsWith('arrow')) {
          const delta = e.shiftKey ? project.grid : e.altKey ? 0.1 : 1
          const [x, y] = nodes.active.position
          nodes.move([
            x + (key === 'arrowleft' ? -delta : key === 'arrowright' ? delta : 0),
            y + (key === 'arrowdown' ? -delta : key === 'arrowup' ? delta : 0),
          ])
        } else return
      } else if (
        cmd &&
        (key === 'c' || key === 'x') &&
        objects.length &&
        !window.getSelection()?.toString()
      ) {
        clipboard.current = { objects, machine: project.machineId, step: key === 'x' ? 0 : 1 }
        if (key === 'x') remove()
      } else if (cmd && key === 'v' && clipboard.current) paste()
      else if (cmd && key === 'd') clone()
      else if (cmd && key === 'g') group(e.shiftKey)
      else if (cmd && key === 'a') select(visibleShapes(project).map((o) => o.id))
      else if (key === 'delete' || key === 'backspace') remove()
      else if (key === 'escape') {
        choose([])
        draw(null)
      } else if (path && key === 'enter' && path.length > 1) add('path', localizePath(path, false))
      else if (key.startsWith('arrow') && objects.length && !cmd) {
        const delta = e.shiftKey ? project.grid : 1
        change(
          moveSelection(
            project,
            selected,
            key === 'arrowleft' ? -delta : key === 'arrowright' ? delta : 0,
            key === 'arrowdown' ? -delta : key === 'arrowup' ? delta : 0,
          ),
        )
      } else return
      e.preventDefault()
    }
    window.addEventListener('keydown', shortcut)
    return () => window.removeEventListener('keydown', shortcut)
  })
  const available = project.objects.some(
    (o) => project.layers.find((l) => l.id === o.layer)?.visible,
  )
  const mismatch = !fitsMachine(project, m)
  const blocked =
    !online ||
    busy ||
    (!m.simulation && !readyForWork(m)) ||
    !available ||
    errors.invalid ||
    mismatch ||
    !validName(project.name)

  return (
    <>
      <header className="studio-actions row">
        <h1>{t('workspace')}</h1>
        <div className="project-id grow">
          <input
            aria-label={t('projectName')}
            value={project.name}
            disabled={!canOperate || busy}
            maxLength={96}
            onChange={(e) => change({ ...project, name: e.target.value })}
          />
          {dirty && (
            <span className="dirty" title={t('draftHelp')} aria-label={t('dirty')} role="img" />
          )}
        </div>
        <IconButton label={t('openProject')} onClick={() => navigate('projects')}>
          <FolderOpen />
        </IconButton>
        {canOperate && (
          <>
            <IconButton
              label={t('undo')}
              disabled={!past.length || busy}
              onClick={() => history(false)}
            >
              <Undo2 />
            </IconButton>
            <IconButton
              label={t('redo')}
              disabled={!future.length || busy}
              onClick={() => history(true)}
            >
              <Redo2 />
            </IconButton>
            <IconButton label={t('display')} onClick={() => configure(true)}>
              <Ruler />
            </IconButton>
            <FileButton
              disabled={busy}
              label={
                <>
                  <Upload />
                  {t('importDesign')}
                </>
              }
              accept=".svg,.dxf,.png,.jpeg,.jpg,.bmp,.pdf"
              choose={(files) => void upload(files[0])}
            />
            <Button
              disabled={busy || errors.invalid || !validName(project.name)}
              onClick={() => void save()}
            >
              <Save />
              {t('saveProject')}
            </Button>
            {row && (
              <IconButton
                label={t('saveCopy')}
                disabled={busy || errors.invalid}
                onClick={() => void save(true)}
              >
                <CopyPlus />
              </IconButton>
            )}
            <IconButton
              label={t('frameStudio')}
              disabled={blocked}
              onClick={() => preview('frame')}
            >
              <Frame />
            </IconButton>
            <Button
              variant="primary"
              title={
                !available
                  ? t('studioHint')
                  : mismatch
                    ? t('transferChange')
                    : !m.simulation && !readyForWork(m)
                      ? t('usbPrepare')
                      : t('review')
              }
              disabled={blocked}
              onClick={() => preview('program')}
            >
              <FileCode2 />
              {t('generate')}
            </Button>
          </>
        )}
        {!canOperate && (
          <Button onClick={() => jsonFile(project, project.name + '.openlaserpi')}>
            {t('download')}
          </Button>
        )}
        <IconButton
          label={t(focusMode ? 'showInspector' : 'focusCanvas')}
          aria-pressed={focusMode}
          onClick={() => focusCanvas(!focusMode)}
        >
          {focusMode ? <PanelRightOpen /> : <PanelRightClose />}
        </IconButton>
      </header>
      {!canOperate && <Notice tone="info">{t('readOnly')}</Notice>}
      {(!m.profile.width || !m.profile.height) && <Notice>{t('areaUnknown')}</Notice>}
      {errors.invalid && (
        <Notice tone="error">
          <button
            type="button"
            className="link"
            onClick={() => {
              focusCanvas(false)
              requestAnimationFrame(() => errors.focus())
            }}
          >
            {t('studioInputError')}
          </button>
        </Notice>
      )}
      {!validName(project.name) && <Notice tone="error">{t('invalidName')}</Notice>}
      {mismatch && (
        <Notice tone="error">
          {t('transferChange')}{' '}
          {canOperate && (
            <Button disabled={!online || busy} onClick={() => adapt(true)}>
              {t('useCurrent')}
            </Button>
          )}
        </Notice>
      )}
      <div className={'studio-grid' + (focusMode ? ' focus-canvas' : '')} inert={busy}>
        <Bed
          nodes={nodes}
          locked={locked}
          key={[m.profileId, m.revision, m.offset?.[0], m.offset?.[1]].join('|')}
          project={project}
          change={change}
          selected={selected}
          select={select}
          path={path}
          draw={draw}
          finish={(closed) => {
            if (path) add('path', localizePath(path, closed))
          }}
        >
          {(
            [
              ['rect', Square],
              ['ellipse', Circle],
              ['line', Minus],
              ['polygon', Hexagon],
            ] as const
          ).map(([k, Icon]) => (
            <IconButton key={k} label={t(k === 'line' ? 'lineShape' : k)} onClick={() => add(k)}>
              <Icon />
            </IconButton>
          ))}
          <IconButton
            label={t('newPath')}
            aria-pressed={!!path}
            onClick={() => draw(path ? null : [])}
          >
            <PenTool />
          </IconButton>
          <IconButton label={t('addText')} onClick={() => write({ text: '' })}>
            <Type />
          </IconButton>
        </Bed>
        <DecimalScope.Provider value={errors.report}>
          <Inspector
            nodes={nodes}
            locked={locked}
            lock={lock}
            invalid={errors.invalid}
            project={project}
            change={change}
            selected={selected}
            select={select}
            layer={layer}
            setLayer={setLayer}
            addLayer={addLayer}
            editText={(object) => write({ text: object.text, object })}
            duplicate={() => clone()}
            remove={remove}
            group={group}
            recipes={recipes ?? []}
            savePreset={(p) => savePreset(newRecipe(p, m.profileId, m.revision))}
            tab={tab}
            show={show}
          />
        </DecimalScope.Provider>
      </div>
      {transfer && (
        <TargetCopy
          project={project}
          dirty={dirty}
          recipes={recipes ?? []}
          close={() => adapt(false)}
        />
      )}
      {grid && <GridSettings project={project} change={change} close={() => configure(false)} />}
      {recipe && (
        <RecipeEditor initial={recipe} close={() => savePreset(undefined)} done={reload} />
      )}
      {review && (
        <Review project={project} framing={review === 'frame'} close={() => preview(null)} />
      )}
      {pdf && <PdfImport file={pdf} close={() => documentFile(undefined)} add={addShape} />}
      {dxf && <Units close={() => units(undefined)} select={(unit) => void upload(dxf, unit)} />}
      {text && (
        <Modal title={t(text.object ? 'editText' : 'addText')} close={() => write(undefined)}>
          <form
            className="stack"
            onSubmit={(e) => {
              e.preventDefault()
              outline()
            }}
          >
            <Field label={t('text')} help={t('fontHint')}>
              <input
                autoFocus
                required
                value={text.text}
                maxLength={120}
                onChange={(e) => write({ ...text, text: e.target.value })}
              />
            </Field>
            <div className="row end">
              <Button onClick={() => write(undefined)}>{t('cancel')}</Button>
              <Button disabled={busy || !text.text.trim()} type="submit" variant="primary">
                {t('apply')}
              </Button>
            </div>
          </form>
        </Modal>
      )}
    </>
  )
}
