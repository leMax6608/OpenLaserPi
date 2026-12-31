import { preference, remember } from '../utils/preferences'
import {
  copyArtwork,
  pasteArtwork as insertArtwork,
  type ArtworkClip,
} from '../features/studio/clipboard'
import { isQrArtwork } from '../features/studio/qrArtwork'
import { CodeDialog } from '../features/studio/CodeDialog'
import { PenActions, PenInspector } from '../features/studio/PenInspector'
import { flushSync } from 'react-dom'
import { useReviewWindow } from '../features/useReviewWindow'
import {
  acceptsVectors,
  batchIssue,
  readArtwork,
  isArtwork,
  positionImport,
  type ArtworkFile,
} from '../features/studio/importSet'
import { ArtworkGallery } from '../features/studio/ArtworkGallery'
import { DrawingLayers } from '../features/studio/DrawingLayers'
import { inspectArtwork, type PendingDrawing } from '../features/studio/vectorLayers'
import { SignDialog } from '../features/studio/SignDialog'
import { BatchImport } from '../features/studio/BatchImport'
import { useEffect, useState, useRef, useMemo } from 'react'
import {
  ClipboardPaste,
  CopyPlus,
  Download,
  Circle,
  Scaling,
  SlidersHorizontal,
  FileCode2,
  CheckCheck,
  Move,
  Scan,
  PanelRightOpen,
  PanelRightClose,
  FolderOpen,
  Images,
  Hexagon,
  Minus,
  PenTool,
  Redo2,
  Ruler,
  Save,
  Square,
  Tag,
  QrCode,
  Type,
  Undo2,
  Upload,
  X,
} from 'lucide-react'
import {
  libraryTypes,
  isProgram,
  libraryRoute,
  uploadFile,
  useFileDrop,
} from '../features/openFile'
import { importProject, projectFile } from '../features/projectFile'
import { acceptsIntake } from '../features/studio/intake'
import { api, ApiError, download } from '../api/http'
import type { Entry, Asset } from '../api/types'
import { prepareDesign } from '../features/studio/job'
import { readyForWork } from '../features/usb/review'
import { useApp } from '../components/context'
import { Button, FileButton, IconButton, Modal, Notice } from '../components/ui'
import { useLang } from '../locales'
import { PdfImport } from '../features/studio/PdfImport'
import { SheetDialog } from '../features/studio/SheetDialog'
import { sheetArea, sheetIssue, sheetWarning } from '../features/studio/sheet'
import { initialPosition, drawingArea } from '../features/studio/workArea'
import { visibleShapes } from '../features/studio/selection'
import { TargetCopy } from '../features/studio/TargetCopy'
import { fitsMachine, selectedBinding } from '../features/studio/target'
import { HeadPanel } from '../features/studio/HeadPanel'
import { Bed } from '../features/studio/Bed'
import { useNodes } from '../features/studio/useNodes'
import { DecimalScope, useDecimalErrors } from '../components/decimalScope'
import { Inspector } from '../features/studio/Inspector'
import { usePresets } from '../features/studio/usePresets'
import { RecipeEditor } from '../features/studio/RecipeEditor'
import { GridSettings } from '../features/studio/GridSettings'
import { TextTool } from '../features/studio/TextTool'
import { labelTarget } from '../features/studio/lettering'
import { Review } from '../features/studio/Review'
import { PlaceDialog } from '../features/studio/PlaceDialog'
import {
  artworkName,
  effective,
  insertProcessLayers,
  id,
  importShape,
  localizePath,
  makeShape,
  members,
  moveSelection,
  newDesign,
  newLayer,
  newRecipe,
  snapshot,
  withinProjectLimits,
} from '../features/studio/model'
import type {
  Design,
  Imported,
  Kind,
  Point,
  Recipe,
  Shape,
  Summary,
} from '../features/studio/model'

import { StudioOptions, useCompactToolbar } from '../features/studio/StudioOptions'
import { ProjectPicker } from '../features/studio/ProjectShelf'
import { copiedName } from '../features/studio/projectList'
import { validStockText as validName } from '../features/studio/materials'
import {
  assertStored,
  localKey,
  readDraft,
  type EditorInitial,
  type EditStep,
} from '../features/studio/drafts'
type TextValue = { object?: Shape; initial?: string }
const keyValid = (key: string) => /^[a-zA-Z0-9_-]+$/.test(key)
async function importFile(source: ArtworkFile | string, unit: string) {
  if (typeof source === 'string') {
    if (!keyValid(source)) throw new ApiError('invalid')
    const row = await api<Asset>('/files/' + source)
    if (!row || row.kind !== 'design') throw new ApiError('compiled')
    source = row
  }
  const artwork = await readArtwork(source, unit, undefined, true)
  return { ...inspectArtwork(artwork, source.name), name: source.name }
}
export default function Studio() {
  const { t } = useLang()
  const {
    action,
    user,
    canOperate,
    notify,
    navigate,
    status: { machine: m, instance },
    studio,
    path: viewPath,
  } = useApp()
  const [initial, show] = useState<EditorInitial>()
  const [broken, setBroken] = useState<string>()
  const [blocked, protect] = useState(false)
  const [error, failed] = useState(false)
  const [unit, choose] = useState<string>()
  const key = viewPath.split('/')[1],
    asset = viewPath.split('/')[2]
  const [profile] = useState(() => ({ key: m.profileId, binding: selectedBinding(m) }))
  const stored = localKey(user.id, key, asset)
  useEffect(() => {
    if (initial || broken !== undefined || error || unit === '') return
    let alive = true
    void action(async () => {
      let project: Design = { ...newDesign(t, profile.key), machineBinding: profile.binding }
      let row: Entry<Design> | undefined
      const editing = key && key !== 'new' && key !== 'asset'
      const previous = studio.last.current
      if (canOperate && previous?.dirty && previous.stored !== stored) {
        try {
          assertStored(sessionStorage, previous.stored, previous.project, previous.pen)
        } catch {
          protect(true)
          return
        }
      }
      const cached =
        canOperate &&
        previous?.stored === stored &&
        (previous.dirty || previous.instance === instance)
          ? previous
          : null
      let draft
      if (canOperate && !cached) {
        try {
          draft = readDraft(sessionStorage, stored)
        } catch (e) {
          // A denied storage API means there is no accessible backup. A
          // malformed backup must not be erased by mounting a clean editor.
          if (!(e instanceof DOMException && e.name === 'SecurityError')) {
            setBroken(sessionStorage.getItem(stored) ?? '')
            return
          }
        }
      }
      if (editing) {
        if (!keyValid(key)) throw new ApiError('invalid')
        try {
          row = await api<Entry<Design>>('/projects/' + key)
          project = row.data
        } catch (e) {
          // Only a live, account-scoped editor with a server-issued base can
          // resume after a transient read failure. Saving still requires both
          // revision and digest on the server. Never suppress auth failures.
          if (
            e instanceof ApiError &&
            [0, 502, 503, 504].includes(e.status) &&
            cached?.dirty &&
            cached.instance === instance &&
            cached.row?.id === key &&
            cached.row.contentHash
          ) {
            if (alive) {
              notify(t('draftOffline'))
              show(cached)
            }
            return
          }
          if (!(e instanceof ApiError && e.status === 404 && (cached?.dirty || draft))) throw e
        }
      }
      if (!alive) return
      if (
        cached &&
        (cached.dirty || cached.row) &&
        (!editing ||
          (row &&
            cached.row?.revision === row.revision &&
            cached.row.contentHash === row.contentHash))
      ) {
        show(cached)
        return
      }
      const restored = cached?.dirty ? cached : draft
      if (restored) {
        const outdated =
          !!editing &&
          (!row ||
            row.revision !== draft?.revision ||
            (draft.contentHash !== undefined && row.contentHash !== draft.contentHash))
        if (!outdated && !restored.pen) notify(t('recovered'))
        show({
          project: restored.project,
          pen: restored.pen,
          focus: cached?.focus && outdated ? { ...cached.focus, saved: undefined } : cached?.focus,
          volatile: cached?.volatile,
          dirty: true,
          row: outdated ? undefined : row,
          outdated,
        })
        return
      }
      if (key === 'asset' && asset) {
        try {
          const { data, name, drawing } = await importFile(asset, unit ?? '')
          if (!alive) return
          project = { ...project, name: artworkName(name) }
          if (drawing && canOperate) {
            show({ project, dirty: false, drawing })
            return
          }
          project = importShape(project, project.layers[0], data, name, t).project
        } catch (e) {
          if (e instanceof ApiError && e.code === 'dxfUnits' && unit == null) {
            choose('')
            return
          }
          throw e
        }
      }
      if (alive)
        show({
          project,
          row,
          dirty: key === 'asset',
          imported: key === 'asset' ? project.objects.at(-1) : undefined,
        })
    }).then((ok) => {
      if (alive && !ok) failed(true)
    })
    return () => {
      alive = false
    }
  }, [
    initial,
    broken,
    error,
    action,
    t,
    key,
    asset,
    unit,
    stored,
    profile,
    canOperate,
    notify,
    studio,
    instance,
  ])
  if (broken !== undefined && canOperate)
    return (
      <div className="blank">
        <Notice tone="warning" alert>
          {t('studioBrokenDraft')}
        </Notice>
        <div className="row wrap">
          <Button onClick={() => download(broken, 'studio-draft.json')}>{t('download')}</Button>
          <Button onClick={() => navigate('projects')}>{t('projects')}</Button>
          <Button
            onClick={() => {
              try {
                if (sessionStorage.getItem(stored) === broken) sessionStorage.removeItem(stored)
                setBroken(undefined)
              } catch {
                notify(t('error.unsaved'), true)
              }
            }}
          >
            {t('draftRemove')}
          </Button>
        </div>
      </div>
    )
  if (blocked)
    return (
      <div className="blank">
        <Notice tone="error" alert>
          {t('projectSaveFirst')}
        </Notice>
        <Button onClick={() => navigate(studio.path)}>{t('projectReturn')}</Button>
      </div>
    )
  return initial ? (
    <Editor initial={initial} stored={stored} />
  ) : unit === '' ? (
    <Units close={() => navigate('files')} select={choose} />
  ) : error ? (
    <div className="blank">
      <Notice tone="error">{t('failProject')}</Notice>
      <div className="row">
        <Button onClick={() => failed(false)}>{t('retry')}</Button>
        <Button onClick={() => navigate(key === 'asset' ? 'files' : 'projects')}>
          {t(key === 'asset' ? 'files' : 'projects')}
        </Button>
      </div>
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
  const { t, language } = useLang()
  const direct = useRef(false)
  const beginReview = useReviewWindow()
  const {
    status: { machine: m, instance },
    studio,
    path: viewPath,
    action,
    canOperate,
    notify,
    navigate,
    savedProject,
    protectDrawing,
    online,
  } = useApp()
  const mounted = useRef(false)
  useEffect(() => {
    mounted.current = true
    return () => {
      mounted.current = false
    }
  }, [])
  const [project, set] = useState(() => {
    // Opening an asset from the file library follows the same work offset
    // and no-rescale placement rules as dropping it in a blank editor.
    const { project: first, imported } = initial
    if (!imported || !fitsMachine(first, m)) return first
    const object = first.objects.find((o) => o.id === imported.id)
    return object ? positionImport(first, object, drawingArea(m, online)).project : first
  })
  const [focusRequest, reveal] = useState<'import' | 'edit' | undefined>(
    initial.imported ? 'import' : undefined,
  )
  const renaming = useRef<Design | null>(null)
  const [row, record] = useState(initial.row)
  const [saved, mark] = useState(
    initial.dirty && (!initial.pen?.clean || initial.outdated)
      ? initial.focus?.saved
      : initial.project,
  )
  const [path, trace] = useState<Point[] | null>(initial.pen?.points ?? null)
  const [removed, keep] = useState<Point[]>([])
  const dirty = project !== saved || !!path?.length
  const savedSource = row && !dirty ? { id: row.id, revision: row.revision } : undefined
  const [unprotected, warn] = useState(initial.volatile ?? false)
  const [past, before] = useState<EditStep[]>(initial.focus?.past ?? [])
  const [future, after] = useState<EditStep[]>(initial.focus?.future ?? [])
  const [editor] = useState(id)
  const [clip, setClip] = useState(() => studio.clipboard.current)
  const clipboard = clip?.instance === instance ? clip : null
  useEffect(() => {
    if (clip && clip.instance !== instance) {
      studio.clipboard.current = null
      setClip(null)
    }
  }, [clip, instance, studio])
  const [locked, lock] = useState(initial.focus?.locked ?? false)
  const [selected, choose] = useState<string[]>(
    initial.focus?.selected ?? (initial.imported ? [initial.imported.id] : []),
  )
  const [active, setLayer] = useState(
    initial.pen?.layer ?? initial.focus?.active ?? initial.imported?.layer ?? project.layers[0].id,
  )
  const [tab, show] = useState(initial.focus?.tab ?? (initial.imported ? 'objects' : 'layers'))
  const pen = useMemo(
    () => (path?.length ? { points: path, layer: active, clean: project === saved } : undefined),
    [path, active, project, saved],
  )
  function draw(next: Point[] | null) {
    if (path && next && next.length < path.length) {
      keep([...removed, path[path.length - 1]])
    } else {
      if (next && path && next.length > path.length) {
        const last = path.at(-1),
          point = next.at(-1)!
        if (!point.every((n) => Number.isFinite(n) && Math.abs(n) <= 10000)) {
          notify(t('penRange'), true)
          return
        }
        if (last && Math.hypot(last[0] - point[0], last[1] - point[1]) < 0.000001) return
      }
      keep([])
    }
    trace(next)
  }
  const { rows: recipes, reload, failed: materialsFailed } = usePresets()
  const [recipe, savePreset] = useState<Recipe>()
  const [text, write] = useState<TextValue>()
  const [signs, makeSigns] = useState<string>()
  const [qr, codeDialog] = useState<{ object?: Shape }>()
  function editArtwork(object: Shape) {
    if (isQrArtwork(object)) codeDialog({ object })
    else write({ object })
  }
  const [grid, configure] = useState(false)
  const [align, setAlign] = useState(() => preference('studio-alignment') !== 'off')
  function rememberAlignment(enabled: boolean) {
    setAlign(enabled)
    remember('studio-alignment', enabled ? 'on' : 'off')
  }
  const errors = useDecimalErrors()
  const [transfer, adapt] = useState(false)
  const [review, preview] = useState<'program' | 'frame' | null>(null)
  const [headSession, openHead] = useState<string>()
  const [focusMode, focusCanvas] = useState(false)
  const compactTools = useCompactToolbar() && canOperate
  const toggleFocus = () => {
    openHead(undefined)
    focusCanvas(!focusMode)
  }
  const exportProject = () => download(JSON.stringify(project), project.name + '.openlaserpi.json')
  const [placing, place] = useState<'single' | 'series' | 'all' | 'sheet' | 'fit' | 'head'>()
  const [busy, wait] = useState(false)
  const editing = useRef(false)
  const [dxf, units] = useState<ArtworkFile>()
  const [gallery, browse] = useState(false)
  const [picker, switcher] = useState(false)
  function openProjects() {
    if (busy || path || review) return
    if (errors.invalid) return errors.focus()
    if (headSession) openHead(undefined)
    switcher(true)
  }
  function closeProjects() {
    flushSync(() => switcher(false))
    document.getElementById('studio-open-project')?.focus({ preventScroll: true })
  }
  function pickProject(next: string) {
    if (dirty) {
      try {
        assertStored(sessionStorage, stored, project, pen)
      } catch {
        closeProjects()
        notify(t('projectSaveFirst'), true)
        return
      }
    }
    switcher(false)
    navigate(next)
  }
  const [pdf, documentFile] = useState<File>()
  const [drawing, inspect] = useState<PendingDrawing | undefined>(initial.drawing)
  const [batch, importMany] = useState<ArtworkFile[]>()
  const [importProblem, reportImport] = useState<string>()
  useEffect(() => {
    const request = studio.entering.current
    if (!request || request.path !== viewPath) return
    studio.entering.current = null
    if (!canOperate || !online || dirty || row || !acceptsIntake(request, viewPath, instance, m)) {
      reportImport('openContextChanged')
      return
    }
    if (request.files.length === 1) documentFile(request.files[0])
    else importMany(request.files)
  }, [studio, viewPath, canOperate, online, dirty, row, instance, m])
  const layer = project.layers.find((l) => l.id === active) ?? project.layers[0]
  const objects = project.objects.filter((o) => selected.includes(o.id))
  const mismatch = !fitsMachine(project, m)
  const session = [instance, m.profileId, m.revision, m.simulation].join(':')
  const headAvailable =
    canOperate &&
    online &&
    !mismatch &&
    m.connected &&
    !m.fault &&
    !!m.work &&
    !!m.offset &&
    !!m.position &&
    (m.simulation ||
      !!(m.usb?.active && m.usb.owned && !m.usb.uncertain && m.state !== 'unreferenced'))
  const headOpen = headAvailable && headSession === session
  useEffect(() => {
    if (headSession && !headOpen) openHead(undefined)
  }, [headOpen, headSession])
  function closeHead() {
    flushSync(() => openHead(undefined))
    document.querySelector<HTMLElement>('.head-toggle')?.focus({ preventScroll: true })
    if (window.matchMedia('(max-width: 760px)').matches) window.scrollTo(0, 0)
  }
  function toggleHead() {
    if (headOpen) return closeHead()
    if (!headAvailable || busy || path || review) return
    if (errors.invalid) return errors.focus()
    nodes.exit()
    focusCanvas(false)
    openHead(session)
  }
  const [outdated, detach] = useState(!!initial.outdated)
  useEffect(() => {
    if (!canOperate) return
    // The URL can already point at the next page while this editor is still mounted.
    studio.remember(viewPath)
    studio.last.current = {
      instance,
      stored,
      project,
      row,
      dirty,
      pen,
      volatile: dirty && unprotected,
      outdated,
      focus: { active, selected, tab, locked, past, future, saved },
    }
  }, [
    studio,
    viewPath,
    canOperate,
    instance,
    stored,
    project,
    row,
    dirty,
    pen,
    unprotected,
    outdated,
    active,
    selected,
    tab,
    locked,
    past,
    future,
    saved,
  ])
  useEffect(() => {
    if (!canOperate) return
    try {
      if (dirty)
        sessionStorage.setItem(
          stored,
          JSON.stringify({
            revision: row?.revision,
            contentHash: row?.contentHash,
            project,
            pen,
            updated: Date.now() / 1000,
          }),
        )
      else sessionStorage.removeItem(stored)
      warn(false)
      protectDrawing(false)
    } catch {
      warn(dirty)
      protectDrawing(dirty)
    }
  }, [dirty, project, pen, stored, row, canOperate, protectDrawing])
  function step(): EditStep {
    return { project, selected, active: layer.id, tab }
  }
  function change(p: Design) {
    if (!canOperate || review) return false
    if (p.objects !== project.objects && !withinProjectLimits(p)) {
      notify(t('studioChangeLimit'), true)
      return false
    }
    openHead(undefined)
    before(snapshot(past, step()))
    set(p)
    after([])
    return true
  }
  const generatedName = !row && project.name === t('untitled')
  function history(redo: boolean) {
    if (path) {
      if (redo && removed.length) {
        trace([...path, removed[removed.length - 1]])
        keep(removed.slice(0, -1))
      } else if (!redo && path.length) draw(path.slice(0, -1))
      return
    }
    const source = redo ? future : past
    if (!source.length || !canOperate) return
    openHead(undefined)
    if (redo) {
      after(future.slice(0, -1))
      before(snapshot(past, step()))
    } else {
      before(past.slice(0, -1))
      after(snapshot(future, step()))
    }
    const previous = source[source.length - 1]
    set(previous.project)
    choose(previous.selected)
    if (previous.selected.length) reveal('edit')
    setLayer(previous.active)
    show(previous.tab)
    if (
      !nodes.shape ||
      previous.selected.length !== 1 ||
      previous.selected[0] !== nodes.shape.id ||
      !previous.project.objects.some((o) => o.id === nodes.shape?.id && o.kind === 'path')
    )
      nodes.exit()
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
  function finishPath(closed: boolean) {
    if (path && path.length >= (closed ? 3 : 2)) add('path', localizePath(path, closed))
  }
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
    const bed = drawingArea(m, online)
    const area = project.sheet && !sheetIssue(project.sheet, bed) ? sheetArea(project.sheet) : bed
    const width = Math.min(80, (m.profile.width ?? 400) * 0.5, area.w)
    const height = Math.min(50, (m.profile.height ?? 400) * 0.5, area.h)
    const target = acceptsVectors(layer)
      ? layer
      : newLayer(t('layer') + ' ' + (project.layers.length + 1))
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
    // Drawing must never re-enable a hidden layer or its previous output.
    const layers = target === layer ? project.layers : insertProcessLayers(project, [target], t)
    if (!change({ ...project, layers, objects: [...project.objects, o] })) return
    draw(null)
    setLayer(target.id)
    choose([o.id])
    reveal('edit')
    show('objects')
  }
  function rememberClip(value: ArtworkClip | null) {
    studio.clipboard.current = value
    setClip(value)
  }
  function copySelection(cut = false, focusDrawing = false) {
    if (busy || path || review || !canOperate || !objects.length) return
    if (errors.invalid) return errors.focus()
    const value = copyArtwork(project, objects, instance, editor, cut)
    if (!value) return notify(t('studioPasteRemoved'), true)
    rememberClip(value)
    if (cut) remove()
    if (focusDrawing && window.matchMedia('(max-width: 760px)').matches) jump('drawing')
  }
  function paste(separate = false) {
    if (busy || path || review || !canOperate) return
    if (errors.invalid) return errors.focus()
    const buffer = separate ? copyArtwork(project, objects, instance, editor) : clipboard
    if (!buffer) return
    if (layoutIssue) return notify(t(layoutIssue), true)
    const result = insertArtwork(project, buffer, editor, layoutProps.area, t, separate)
    if (typeof result === 'string') return notify(t(result), true)
    if (!change(result.project)) return
    nodes.exit()
    choose(result.added.map((o) => o.id))
    setLayer(result.added[result.added.length - 1].layer)
    reveal(separate || editor !== buffer.editor ? 'import' : 'edit')
    show('objects')
    if (!separate && editor === buffer.editor) rememberClip({ ...buffer, step: buffer.step + 1 })
    if (editor !== buffer.editor) notify(t('artworkNewLayers'))
    if (separate && window.matchMedia('(max-width: 760px)').matches) jump('drawing')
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
    if (busy || editing.current || direct.current || !canOperate) return
    editing.current = true
    wait(true)
    try {
      await action(work, message)
    } finally {
      editing.current = false
      if (mounted.current) wait(false)
    }
  }
  async function save(copy = false) {
    if (path || busy || !canOperate || review) return
    if (!validName(project.name)) {
      document.getElementById('studio-title')?.focus()
      return
    }
    if (errors.invalid) {
      errors.focus()
      return
    }
    await exclusive(async () => {
      const updating = row && !copy
      const valueToSave = copy
        ? { ...project, name: copiedName(project.name, await api<Summary[]>('/projects')) }
        : project
      let value: Entry<Design>
      try {
        value = await api<Entry<Design>>(
          updating
            ? '/projects/' +
                row.id +
                '?revision=' +
                row.revision +
                (row.contentHash ? '&base=' + encodeURIComponent(row.contentHash) : '')
            : '/projects',
          updating ? 'PUT' : 'POST',
          valueToSave,
        )
      } catch (error) {
        if (
          updating &&
          error instanceof ApiError &&
          ['conflict', 'notFound'].includes(error.code)
        ) {
          if (mounted.current) {
            record(undefined)
            mark(undefined)
            detach(true)
            notify(t('draftOutdated'), true)
          }
          return
        }
        throw error
      }
      if (!mounted.current) return
      if (!updating) {
        if (!savedProject(value.id)) return
        try {
          sessionStorage.removeItem(stored)
        } catch {
          // The server already has this drawing, even in a storage-free tab.
        }
      }
      if (copy) set(valueToSave)
      record(value)
      mark(valueToSave)
      detach(false)
      notify(t('saved'))
    })
  }
  function importedName(next: Design, name: string) {
    return generatedName && !dirty && !project.objects.length && validName(name)
      ? { ...next, name: artworkName(name) }
      : next
  }
  function addShape(data: Imported, name: string, interval?: number) {
    const result = importShape(project, layer, data, name, t)
    if (interval !== undefined && data.kind === 'image') {
      const created = result.project.layers.find((l) => l.id === result.object.layer)!
      created.engrave.interval = interval
    }
    const placed =
      !placeIssue && (!project.sheet || !sheetIssue(project.sheet, bed))
        ? positionImport(result.project, result.object, layoutProps.area)
        : { project: result.project, crowded: false }
    if (!change(importedName(placed.project, name))) return
    if (placed.crowded) notify(t('studioImportCrowded'), true)
    choose([result.object.id])
    reveal('import')
    setLayer(result.object.layer)
    show('objects')
    documentFile(undefined)
    units(undefined)
  }
  function receive(files: ArtworkFile[]) {
    if (!files.length || busy || !canOperate || !online || path || batch || drawing) return
    if (errors.invalid) {
      errors.focus()
      return
    }
    reportImport(undefined)
    if (files.length > 1) {
      const problem =
        batchIssue(files) || placeIssue || (project.sheet && sheetIssue(project.sheet, bed))
      if (problem) reportImport(problem)
      else importMany(files)
      return
    }
    const file = files[0]
    if (!('id' in file) && projectFile(file.name)) {
      if (dirty) {
        try {
          assertStored(sessionStorage, stored, project, pen)
        } catch {
          reportImport('projectSaveFirst')
          return
        }
      }
      void exclusive(async () => {
        const path = await importProject(file, () => mounted.current)
        if (path && mounted.current) navigate(path)
      })
    } else if (!('id' in file) && isProgram(file.name)) {
      void exclusive(async () => {
        const saved = await uploadFile(file)
        if (mounted.current) navigate(libraryRoute(saved))
      })
    } else void upload(file)
  }
  const drop = useFileDrop(
    canOperate && online && !busy && !path && !errors.invalid && !batch && !drawing && !gallery,
    receive,
  )
  async function upload(file: ArtworkFile, unit = '') {
    if (!('id' in file) && file.name.toLowerCase().endsWith('.pdf')) {
      documentFile(file)
      return
    }
    await exclusive(async () => {
      try {
        const { data, name, drawing } = await importFile(file, unit)
        if (!mounted.current) return
        if (drawing) {
          units(undefined)
          if (layoutIssue) reportImport(layoutIssue)
          else inspect(drawing)
        } else addShape(data, name)
      } catch (e) {
        if (e instanceof ApiError && e.code === 'dxfUnits' && !unit) {
          units(file)
          return
        }
        throw e
      }
    })
  }
  useEffect(() => {
    // Only the explicit paste event can supply artwork. Never fetch URLs
    // or send clipboard text, markup or machine programs to the importer.
    function pasteArtwork(event: ClipboardEvent) {
      if (
        !canOperate ||
        !online ||
        busy ||
        headOpen ||
        nodes.active ||
        path ||
        review ||
        event.defaultPrevented ||
        !event.clipboardData?.files.length ||
        document.querySelector('dialog[open]') ||
        (event.target instanceof Element &&
          event.target.closest('input,textarea,select,[contenteditable]'))
      )
        return
      const files = Array.from(event.clipboardData.files)
      if (!files.every(isArtwork)) return
      event.preventDefault()
      receive(files)
    }
    function shortcut(e: KeyboardEvent) {
      if (
        !canOperate ||
        e.defaultPrevented ||
        e.isComposing ||
        document.querySelector('dialog[open]')
      )
        return
      const cmd = e.metaKey || e.ctrlKey
      const key = e.key.toLowerCase()
      const target = e.target instanceof Element ? e.target : null
      const field = target?.closest<HTMLElement>('input,textarea,select,[contenteditable]')
      if (cmd && key === 's' && !e.altKey && !e.shiftKey) {
        e.preventDefault()
        if (busy || e.repeat) return
        if (path) return notify(t('studioFinishPath'), true)
        if (errors.invalid) return errors.focus()
        if (!validName(project.name)) {
          document.getElementById('studio-title')?.focus()
          return
        }
        // Numeric controls commit on blur. Let React publish that update
        // before dispatching to the current Save button and its fresh props.
        if (field) flushSync(() => field.blur())
        document.getElementById('studio-save-project')?.click()
        return
      }
      const pointHistory =
        path &&
        cmd &&
        (key === 'z' || key === 'y') &&
        field?.closest('.pen-inspector') &&
        Array.from(
          document.querySelectorAll<HTMLInputElement>('.pen-inspector input[type="text"]'),
        ).every((n) => !n.value)
      if (busy || (field && !pointHistory)) return
      if (path) {
        if (cmd && (key === 'z' || key === 'y')) history(e.shiftKey || key === 'y')
        else if (key === 'escape') draw(null)
        else if (!cmd && (key === 'delete' || key === 'backspace')) history(false)
        else if (
          !cmd &&
          key === 'enter' &&
          path.length >= (e.shiftKey ? 3 : 2) &&
          !target?.closest('button')
        )
          finishPath(e.shiftKey)
        else return
        e.preventDefault()
        return
      }
      if (headOpen) {
        if (key === 'escape') {
          e.preventDefault()
          closeHead()
        }
        return
      }
      if (cmd && key === 'enter' && !e.shiftKey && !e.altKey) {
        if (!e.repeat) void quickReview()
      } else if (cmd && key === 'o' && !e.shiftKey && !e.altKey) {
        if (!e.repeat) openProjects()
      } else if (cmd && (key === 'z' || key === 'y')) history(e.shiftKey || key === 'y')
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
        if (!e.repeat) copySelection(key === 'x')
      } else if (cmd && key === 'v' && clipboard && !e.shiftKey) paste()
      else if (cmd && key === 'd') paste(true)
      else if (cmd && key === 'g') group(e.shiftKey)
      else if (cmd && key === 'a') select(visibleShapes(project).map((o) => o.id))
      else if (key === 'delete' || key === 'backspace') remove()
      else if (key === 'escape') {
        choose([])
        draw(null)
      } else if (key.startsWith('arrow') && objects.length && !cmd) {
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
    window.addEventListener('paste', pasteArtwork)
    return () => {
      window.removeEventListener('keydown', shortcut)
      window.removeEventListener('paste', pasteArtwork)
    }
  })
  function jump(to: 'drawing' | 'process' | 'size') {
    openHead(undefined)
    if (to === 'drawing') {
      document.querySelector<HTMLElement>('.studio-actions')?.focus({ preventScroll: true })
      window.scrollTo(0, 0)
      return
    }
    // Reveal the target before moving focus. A deferred callback could steal
    // focus from the operator's next edit between selection and text input.
    flushSync(() => {
      focusCanvas(false)
      if (errors.invalid) return
      if (path) return
      if (to === 'size') show('objects')
      else {
        nodes.exit()
        const useSelection =
          objects.length === 1 ||
          (objects.length > 1 && objects.every((o) => o.layer === layer.id && !o.override))
        show(useSelection ? 'objects' : 'layers')
      }
    })
    if (errors.invalid) return errors.focus()
    const panel = document.querySelector<HTMLElement>('.inspector')
    const target = panel?.querySelector<HTMLElement>('[data-studio-jump="' + to + '"]') ?? panel
    if (!target) return
    target.focus({ preventScroll: true })
    const top = document.querySelector('.top')?.getBoundingClientRect().bottom ?? 0
    window.scrollBy(0, target.getBoundingClientRect().top - top - 12)
  }
  const { available, motionOnly } = useMemo(() => {
    const activeLayers = new Map(project.layers.filter((l) => l.visible).map((l) => [l.id, l]))
    let available = false
    for (const shape of project.objects) {
      const current = activeLayers.get(shape.layer)
      if (!current) continue
      available = true
      if (effective(shape, current).power !== 0) return { available, motionOnly: false }
    }
    return { available, motionOnly: available }
  }, [project])
  const bed = drawingArea(m, online)
  const { minX, minY, maxX, maxY, w, h, known, planning } = bed
  const sheetAlert = useMemo(
    () => sheetWarning(project, { minX, minY, maxX, maxY, w, h, known, planning }),
    [project, minX, minY, maxX, maxY, w, h, known, planning],
  )
  const placeIssue = mismatch
    ? 'transferChange'
    : !known && !planning
      ? 'placeUnknown'
      : errors.invalid
        ? 'studioInputError'
        : null
  const layoutIssue =
    placeIssue || (project.sheet && sheetIssue(project.sheet, bed)) || (!online && 'offline')
  const layoutProps = {
    area: project.sheet ? sheetArea(project.sheet) : bed,
    stamp: [instance, m.epoch, m.profileId, m.revision, minX, minY, w, h, known, planning].join(
      ':',
    ),
    available: canOperate && !layoutIssue,
  }
  function applyLayout({
    project: next,
    selected,
    active,
  }: {
    project: Design
    selected: string[]
    active: string
  }) {
    if (!change(drawing ? importedName(next, drawing.name) : next)) return
    reveal(drawing || batch ? 'import' : 'edit')
    setLayer(active)
    choose(selected)
    show('objects')
    draw(null)
    if (drawing) {
      inspect(undefined)
      show('layers')
    } else if (qr) {
      codeDialog(undefined)
      show(qr.object ? 'objects' : 'layers')
      notify(t('qrSaved'))
    } else if (signs !== undefined) {
      makeSigns(undefined)
      write(undefined)
      notify(t('signAssembled'))
    } else importMany(undefined)
  }
  const noFile = busy || !!path || errors.invalid || !validName(project.name)
  const blocked =
    !online ||
    !known ||
    !!path ||
    busy ||
    (!m.simulation && !readyForWork(m)) ||
    !available ||
    !!sheetAlert ||
    errors.invalid ||
    mismatch ||
    !validName(project.name)
  const reason = !online
    ? t('offline')
    : errors.invalid
      ? t('studioInputError')
      : !validName(project.name)
        ? t('studioNameNeeded')
        : !available
          ? t('studioHint')
          : sheetAlert
            ? t(sheetAlert)
            : mismatch
              ? t('transferChange')
              : planning
                ? t('planningLocked')
                : !m.simulation && !readyForWork(m)
                  ? t('usbPrepare')
                  : null
  const directHint =
    reason ??
    (path
      ? t('studioFinishPath')
      : !readyForWork(m)
        ? t('studioNeedsIdle')
        : !m.simulation && !m.usb?.owned
          ? t('error.usbOwner')
          : t('studioDirectHint'))
  const canPrepare =
    canOperate &&
    !blocked &&
    !path &&
    !review &&
    readyForWork(m) &&
    (m.simulation || !!m.usb?.owned)
  async function quickReview() {
    if (!canPrepare || direct.current || editing.current) return
    const stillHere = beginReview()
    const current = () =>
      stillHere() &&
      studio.last.current?.project === project &&
      studio.last.current.instance === instance
    if (!current()) return
    direct.current = true
    wait(true)
    try {
      await action(async () => {
        const result = await prepareDesign(
          project,
          language,
          { instance, epoch: m.epoch },
          current,
          savedSource,
        )
        if (result && current()) navigate('jobs/' + result.id, { ...result, fromStudio: true })
      })
    } finally {
      direct.current = false
      if (mounted.current) wait(false)
    }
  }

  return (
    <>
      <header tabIndex={-1} className="studio-actions row">
        <h1>{t('workspace')}</h1>
        <div className="project-id grow">
          <input
            id="studio-title"
            aria-label={t('projectName')}
            value={project.name}
            disabled={!canOperate || busy}
            maxLength={96}
            onFocus={(event) => {
              if (generatedName) event.currentTarget.select()
            }}
            onMouseDown={(event) => {
              const input = event.currentTarget
              if (!generatedName || event.button !== 0 || document.activeElement === input) return
              // WebKit can collapse a selection made during focus after the
              // click. Handle only the first press on the generated title.
              event.preventDefault()
              input.focus()
            }}
            onChange={(event) => {
              if (!canOperate || review || busy) return
              const next = { ...project, name: event.target.value }
              // One title edit is one undo step. Saving or editing anything
              // else starts a new step even when focus has not moved.
              if (renaming.current === project && dirty) set(next)
              else if (!change(next)) return
              renaming.current = next
            }}
            onBlur={() => {
              renaming.current = null
            }}
            onKeyDown={(event) => {
              if (event.key === 'Enter' && !event.nativeEvent.isComposing)
                event.currentTarget.blur()
            }}
          />
          <div className="project-location">
            <small role="status" title={row && !dirty ? project.name : t('localDraftExplain')}>
              {row && !dirty
                ? t('serverDraft', { revision: row.revision })
                : t(unprotected && dirty ? 'volatileDraft' : 'localDraft')}
            </small>
          </div>
          {canOperate && !compactTools && !path && (
            <button
              className="link project-export"
              type="button"
              disabled={noFile}
              aria-label={t('draftExport')}
              title={t('draftExport')}
              onClick={exportProject}
            >
              <Download />
            </button>
          )}
          {dirty && (
            <span
              className="dirty"
              title={t(unprotected ? 'error.unsaved' : 'draftHelp')}
              aria-label={t('dirty')}
              role="img"
            />
          )}
        </div>
        <IconButton
          id="studio-open-project"
          label={t('openProject')}
          title={t('openProject') + (canOperate ? ' (' + t('guideCtrl') + '/⌘ O)' : '')}
          aria-keyshortcuts={canOperate ? 'Control+O Meta+O' : undefined}
          disabled={busy || !!path}
          onClick={openProjects}
        >
          <FolderOpen />
        </IconButton>
        {canOperate && (
          <>
            <IconButton
              label={t('undo')}
              disabled={busy || (path ? !path.length : !past.length)}
              onClick={() => history(false)}
            >
              <Undo2 />
            </IconButton>
            <IconButton
              label={t('redo')}
              disabled={busy || (path ? !removed.length : !future.length)}
              onClick={() => history(true)}
            >
              <Redo2 />
            </IconButton>
            {!compactTools && (
              <IconButton label={t('display')} onClick={() => configure(true)}>
                <Ruler />
              </IconButton>
            )}
            {!path && (
              <>
                <IconButton
                  label={t('studioFiles')}
                  disabled={busy || !!path || !online}
                  onClick={() => (errors.invalid ? errors.focus() : browse(true))}
                >
                  <Images />
                </IconButton>
                <FileButton
                  accessibleName={t('importDesign')}
                  multiple
                  disabled={busy || !!path || !online}
                  label={
                    <>
                      <Upload />
                      <span className="wide-action">{t('importDesign')}</span>
                      <span className="narrow-action">{t('import')}</span>
                    </>
                  }
                  accept={libraryTypes + ',.pdf,.json'}
                  choose={receive}
                />
              </>
            )}
            <Button
              id="studio-save-project"
              aria-keyshortcuts="Control+S Meta+S"
              title={
                path ? t('studioFinishPath') : t('saveProject') + ' (' + t('guideCtrl') + '/⌘ S)'
              }
              aria-label={t('saveProject')}
              disabled={noFile}
              onClick={() => void save()}
            >
              <Save />
              <span className="wide-action">{t('saveProject')}</span>
              <span className="narrow-action">{t('save')}</span>
            </Button>
            {path ? (
              <PenActions
                count={path.length}
                finish={finishPath}
                cancel={() => draw(null)}
                jump={jump}
              />
            ) : (
              <>
                {row && !compactTools && (
                  <Button
                    className="save-project-copy"
                    aria-label={t('saveCopy')}
                    disabled={noFile}
                    onClick={() => void save(true)}
                  >
                    <CopyPlus /> {t('saveCopy')}
                  </Button>
                )}
                <Button
                  aria-label={available ? t('placeTitle') : undefined}
                  title={t(placeIssue ?? (available ? 'placeTitle' : 'sheetTitle'))}
                  disabled={!!placeIssue || busy || !!path}
                  onClick={() => place(available ? 'single' : 'sheet')}
                >
                  {available ? <Move /> : <Ruler />}
                  {available ? (
                    t('placeShort')
                  ) : (
                    <>
                      <span className="sheet-action-long">{t('sheetTitle')}</span>
                      <span className="sheet-action-narrow">{t('startSheet')}</span>
                    </>
                  )}
                </Button>
                <Button
                  aria-label={t('frameStudio')}
                  title={t(sheetAlert ?? (planning ? 'planningLocked' : 'frameStudio'))}
                  disabled={blocked}
                  onClick={() => preview('frame')}
                >
                  <Scan />
                  {t('frameShort')}
                </Button>
                <div className="studio-dock">
                  <Button variant="ghost" disabled={busy} onClick={() => jump('drawing')}>
                    <PenTool />
                    {t('drawing')}
                  </Button>
                  <Button variant="ghost" disabled={busy || !!path} onClick={() => jump('process')}>
                    <SlidersHorizontal />
                    {t('process')}
                  </Button>
                  <Button variant="ghost" disabled={busy} onClick={() => jump('size')}>
                    <Scaling />
                    {t('mobileSize')}
                  </Button>
                  <Button
                    aria-label={t('generate')}
                    title={reason ?? t('review')}
                    disabled={blocked}
                    onClick={() => preview('program')}
                  >
                    <FileCode2 />
                    {t('gcode')}
                  </Button>
                  <div className="studio-dry">
                    <Button
                      variant="primary"
                      aria-label={t('studioDirect')}
                      aria-describedby={motionOnly ? 'studio-dry' : undefined}
                      title={directHint}
                      aria-keyshortcuts="Control+Enter Meta+Enter"
                      disabled={!canPrepare}
                      onClick={() => void quickReview()}
                    >
                      <CheckCheck />
                      <span className="wide-action">
                        {t(direct.current ? 'loading' : 'studioDirect')}
                      </span>
                      <span className="narrow-action">{t('reviewShort')}</span>
                    </Button>
                    <small
                      id="studio-dry"
                      style={{ visibility: motionOnly ? 'visible' : 'hidden' }}
                    >
                      {t('motionOnlyReview')}
                    </small>
                  </div>
                </div>
              </>
            )}
          </>
        )}
        {!canOperate && (
          <Button disabled={noFile} onClick={exportProject}>
            {t('download')}
          </Button>
        )}
        {compactTools ? (
          <StudioOptions
            name={project.name}
            configure={() => configure(true)}
            focusMode={focusMode}
            toggleFocus={toggleFocus}
            copy={row && !path ? () => void save(true) : undefined}
            download={path ? undefined : exportProject}
            blocked={noFile}
          />
        ) : (
          <IconButton
            label={t(focusMode ? 'showInspector' : 'focusCanvas')}
            aria-pressed={focusMode}
            onClick={toggleFocus}
          >
            {focusMode ? <PanelRightOpen /> : <PanelRightClose />}
          </IconButton>
        )}
      </header>
      {importProblem && (
        <Notice tone="error" alert>
          <div className="row between">
            {t(importProblem)}
            <IconButton label={t('close')} onClick={() => reportImport(undefined)}>
              <X />
            </IconButton>
          </div>
        </Notice>
      )}
      {materialsFailed && canOperate && (
        <Notice tone="warning">
          <div className="row wrap">
            {t('stockNotCurrent')}
            <Button onClick={() => void action(reload)}>{t('retry')}</Button>
          </div>
        </Notice>
      )}
      {unprotected && dirty && (
        <Notice tone="warning" alert>
          <div className="row">
            {t('error.unsaved')}
            <Button disabled={noFile} onClick={exportProject}>
              {t('guideDownload')}
            </Button>
          </div>
        </Notice>
      )}
      {outdated && <Notice>{t('draftOutdated')}</Notice>}
      {!canOperate && <Notice tone="info">{t('readOnly')}</Notice>}
      {(!m.profile.width || !m.profile.height) && <Notice>{t('areaUnknown')}</Notice>}
      {planning && !mismatch && (
        <div className="studio-planning">
          <span>
            <b>{t('planningDesign')}</b> · {t('planningOrigin')}
          </span>
          <button type="button" className="link" onClick={() => navigate('machine')}>
            {t('machine')}
          </button>
        </div>
      )}
      {errors.invalid && (
        <Notice tone="error">
          <button
            type="button"
            className="link"
            onClick={() => {
              flushSync(() => focusCanvas(false))
              errors.focus()
            }}
          >
            {t('studioInputError')}
          </button>
        </Notice>
      )}
      {!validName(project.name) && <Notice tone="error">{t('invalidName')}</Notice>}
      {sheetAlert && !mismatch && (
        <Notice tone="error">
          {t(sheetAlert)}
          {canOperate && available && !placeIssue && !busy && !path && (
            <Button onClick={() => place(sheetAlert === 'error.sheetPaths' ? 'all' : 'sheet')}>
              {t(sheetAlert === 'error.sheetPaths' ? 'sheetFitAll' : 'sheetTitle')}
            </Button>
          )}
        </Notice>
      )}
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
      {clipboard && canOperate && !path && !headOpen && !review && (
        <div className="studio-clipboard">
          <div role="status">
            <b title={clipboard.name}>
              {t('artworkCopied', { count: clipboard.objects.length, name: clipboard.name })}
            </b>
            <small>{t(clipboard.editor === editor ? 'artworkLocal' : 'artworkTransfer')}</small>
          </div>
          <Button disabled={busy} onClick={() => paste()}>
            <ClipboardPaste /> {t('pasteArtwork')}
          </Button>
          <IconButton label={t('clearArtwork')} onClick={() => rememberClip(null)}>
            <X />
          </IconButton>
        </div>
      )}
      <div
        className={'studio-grid' + (focusMode ? ' focus-canvas' : '')}
        inert={busy}
        {...drop.handlers}
      >
        {drop.over && (
          <div className="studio-drop" role="status">
            <Upload />
            <b>{t('fileDropStudio')}</b>
            <small>{t('fileDropProgram')}</small>
          </div>
        )}
        <Bed
          focusRequest={focusRequest}
          focused={() => reveal(undefined)}
          alignment={
            align
              ? { stamp: layoutProps.stamp, area: layoutIssue ? undefined : layoutProps.area }
              : undefined
          }
          start={
            layoutProps.available &&
            !busy && (
              <div className="studio-start">
                <span>{t('startHint')}</span>
                <div role="group" aria-label={t('startCreate')}>
                  <Button aria-label={t('startText')} onClick={() => write({})}>
                    <Type />
                    {t('startType')}
                  </Button>
                  <Button aria-label={t('startSign')} onClick={() => makeSigns('')}>
                    <Tag />
                    {t('startTag')}
                  </Button>
                  <Button aria-label={t('startQR')} onClick={() => codeDialog({})}>
                    <QrCode />
                    {t('qrTitle')}
                  </Button>
                  <Button aria-label={t('startFiles')} onClick={() => browse(true)}>
                    <Images />
                    {t('files')}
                  </Button>
                </div>
              </div>
            )
          }
          headOpen={headOpen}
          headToggle={headAvailable && !path ? toggleHead : undefined}
          editArtwork={canOperate && !busy && !path && !errors.invalid ? editArtwork : undefined}
          editSheet={
            canOperate && !mismatch && !busy && !path && !errors.invalid
              ? () => place('sheet')
              : undefined
          }
          nodes={nodes}
          locked={locked}
          key={[m.profileId, m.revision, m.offset?.[0], m.offset?.[1]].join('|')}
          project={project}
          change={change}
          selected={selected}
          select={select}
          path={path}
          draw={draw}
        >
          {(
            [
              ['rect', Square],
              ['ellipse', Circle],
              ['line', Minus],
              ['polygon', Hexagon],
            ] as const
          ).map(([k, Icon]) => (
            <IconButton
              key={k}
              disabled={!!path}
              label={t(k === 'line' ? 'lineShape' : k)}
              onClick={() => add(k)}
            >
              <Icon />
            </IconButton>
          ))}
          <IconButton
            label={t('newPath')}
            aria-pressed={!!path}
            disabled={!!path?.length || errors.invalid}
            onClick={() => draw(path ? null : [])}
          >
            <PenTool />
          </IconButton>
          <IconButton label={t('addText')} disabled={!!path} onClick={() => write({})}>
            <Type />
          </IconButton>
          <IconButton
            label={t('signEntry')}
            title={t(layoutIssue || 'signEntry')}
            disabled={!layoutProps.available || busy || !!path}
            onClick={() => makeSigns('')}
          >
            <Tag />
          </IconButton>
          <IconButton
            label={t('qrTitle')}
            title={t(layoutIssue || 'qrTitle')}
            disabled={!layoutProps.available || busy || !!path}
            onClick={() => codeDialog({})}
          >
            <QrCode />
          </IconButton>
        </Bed>
        <DecimalScope.Provider value={errors.report}>
          {path ? (
            <PenInspector
              recovered={!!initial.pen && !initial.outdated && path[0] === initial.pen.points[0]}
              layer={layer.name}
              points={path}
              draw={draw}
              unit={project.unit}
              finish={finishPath}
            />
          ) : headOpen ? (
            <HeadPanel
              close={closeHead}
              place={available && !placeIssue ? () => place('head') : undefined}
            />
          ) : (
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
              editArtwork={editArtwork}
              copyArtwork={() => copySelection(false, true)}
              duplicate={() => paste(true)}
              fitSelection={placeIssue || busy || path ? undefined : () => place('fit')}
              layoutCopies={placeIssue || busy || path ? undefined : () => place('series')}
              remove={remove}
              group={group}
              recipes={recipes ?? []}
              savePreset={(p) => savePreset(newRecipe(p, m.profileId, m.revision))}
              tab={tab}
              show={show}
            />
          )}
        </DecimalScope.Provider>
      </div>
      {picker && (
        <ProjectPicker
          active={stored}
          dirty={dirty}
          close={closeProjects}
          pick={pickProject}
          exportProject={!noFile && canOperate ? exportProject : undefined}
        />
      )}
      {transfer && (
        <TargetCopy
          project={project}
          dirty={dirty}
          recipes={recipes ?? []}
          close={() => adapt(false)}
        />
      )}
      {placing === 'sheet' ? (
        <SheetDialog project={project} change={change} close={() => place(undefined)} />
      ) : (
        placing && (
          <PlaceDialog
            project={project}
            selected={placing === 'all' ? [] : selected}
            change={(next) => {
              if (!change(next)) return false
              reveal('edit')
              return true
            }}
            initialHead={placing === 'head'}
            initialSeries={placing === 'series'}
            initialFit={placing === 'fit'}
            select={select}
            close={() => place(undefined)}
          />
        )
      )}
      {grid && (
        <GridSettings
          align={align}
          setAlign={rememberAlignment}
          project={project}
          change={change}
          close={() => configure(false)}
        />
      )}
      {recipe && (
        <RecipeEditor initial={recipe} close={() => savePreset(undefined)} done={reload} />
      )}
      {review && (
        <Review
          project={project}
          saved={savedSource}
          framing={review === 'frame'}
          close={() => preview(null)}
        />
      )}
      {gallery && (
        <ArtworkGallery
          available={online && canOperate}
          close={() => browse(false)}
          insert={(files) => {
            browse(false)
            receive(files)
          }}
        />
      )}
      {drawing && (
        <DrawingLayers
          {...layoutProps}
          drawing={drawing}
          project={project}
          rows={recipes ?? []}
          close={() => {
            if (initial.drawing === drawing) navigate('files')
            else inspect(undefined)
          }}
          apply={applyLayout}
        />
      )}
      {batch && (
        <BatchImport
          files={batch}
          project={project}
          layer={layer}
          {...layoutProps}
          close={() => importMany(undefined)}
          apply={applyLayout}
        />
      )}
      {pdf && <PdfImport file={pdf} close={() => documentFile(undefined)} add={addShape} />}
      {dxf && <Units close={() => units(undefined)} select={(unit) => void upload(dxf, unit)} />}
      {qr && (
        <CodeDialog
          {...layoutProps}
          project={project}
          rows={recipes ?? []}
          editing={qr.object}
          blank={!qr.object && layer.visible ? labelTarget(objects) : undefined}
          close={() => codeDialog(undefined)}
          apply={applyLayout}
        />
      )}
      {signs !== undefined && (
        <SignDialog
          {...layoutProps}
          project={project}
          rows={recipes ?? []}
          text={signs}
          close={() => makeSigns(undefined)}
          apply={applyLayout}
        />
      )}
      {text && signs === undefined && (
        <TextTool
          initial={text.initial}
          sign={
            layoutProps.available && !busy && !path
              ? (value) => {
                  write({ initial: value })
                  makeSigns(value)
                }
              : undefined
          }
          project={project}
          layer={
            text.object ? (project.layers.find((l) => l.id === text.object!.layer) ?? layer) : layer
          }
          editing={text.object}
          blank={!text.object && layer.visible ? labelTarget(objects) : undefined}
          area={project.sheet && !sheetIssue(project.sheet, bed) ? sheetArea(project.sheet) : bed}
          close={() => write(undefined)}
          apply={({ project: next, object }) => {
            if (!change(next)) return
            setLayer(object.layer)
            choose(members(visibleShapes(next), object.id))
            show('objects')
            draw(null)
            write(undefined)
          }}
        />
      )}
    </>
  )
}
