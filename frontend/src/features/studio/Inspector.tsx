import { applicableOperations, acceptsSelection, ownLayer, repairLayer } from './artworkLayers'
import { isQrArtwork } from './qrArtwork'
import { splitProcess } from './lettering'
import { centered, selectionFrame, drawingArea } from './workArea'
import { sheetArea, sheetIssue } from './sheet'
import { activeProfile, fitsMachine } from './target'
import { useState } from 'react'
import {
  AlignHorizontalDistributeCenter,
  ScanLine,
  SlidersHorizontal,
  AlignVerticalDistributeCenter,
  AlignStartVertical,
  AlignEndVertical,
  AlignStartHorizontal,
  AlignEndHorizontal,
  Pencil,
  ArrowDown,
  ArrowUp,
  Copy,
  CopyPlus,
  Eye,
  EyeOff,
  FlipHorizontal2,
  FlipVertical2,
  Group,
  Grid2x2Plus,
  Plus,
  Trash2,
  Ungroup,
  BookmarkPlus,
  BookOpen,
  Layers,
  Shapes,
} from 'lucide-react'
import { Button, Field, IconButton, Notice } from '../../components/ui'
import { Decimal } from '../../components/Decimal'
import { useApp } from '../../components/context'
import { useLang } from '../../locales'
import type { Entry } from '../../api/types'
import {
  arrange,
  unitsOf,
  appliedLabel,
  applyPreset,
  copySettings,
  newProcess,
  compatible,
  effective,
  operationName,
  recipeLabel,
  reorder,
  round,
  toggleGroup,
} from './model'
import type { Design, Layer, Process, Shape, Recipe } from './model'
import { NodeEntry, NodeEditor } from './NodeEditor'
import type { NodeTool } from './useNodes'
import { BatchTransform } from './BatchTransform'
import { visibleShapes } from './selection'
import { MaterialPicker } from './MaterialPicker'
import {
  artwork,
  fitsArtwork,
  stockLabel,
  stockId,
  appliedEntry,
  changedSettings,
} from './materials'
import { UpdatePreset } from './UpdatePreset'
import { QuickMaterial } from './QuickMaterial'
import { ProcessEditor } from './ProcessEditor'

interface Props {
  invalid: boolean
  nodes: NodeTool
  project: Design
  change: (p: Design) => boolean
  selected: string[]
  select: (keys: string[]) => void
  layer: Layer
  setLayer: (key: string) => void
  addLayer: () => void
  editArtwork: (o: Shape) => void
  copyArtwork: () => void
  duplicate: () => void
  layoutCopies?: () => void
  fitSelection?: () => void
  remove: () => void
  group: (undo: boolean) => void
  recipes: Entry<Recipe>[]
  locked: boolean
  lock: (value: boolean) => void
  savePreset: (p: Process) => void
  tab: string
  show: (tab: string) => void
}
export function Inspector({
  nodes,
  project: p,
  change,
  selected,
  select,
  layer: l,
  setLayer,
  addLayer,
  editArtwork,
  copyArtwork,
  duplicate,
  layoutCopies,
  fitSelection,
  remove,
  group,
  invalid,
  recipes,
  savePreset,
  locked,
  lock,
  tab,
  show,
}: Props) {
  const { t, language } = useLang()
  const [picking, pick] = useState<boolean | 'copy'>(false)
  const {
    canOperate,
    online,
    status: { machine: m },
    notify,
  } = useApp()
  const active = p.objects.filter((o) => selected.includes(o.id))
  const target = activeProfile(m)
  const matched = fitsMachine(p, m)
  const groups = unitsOf(active).length
  const obj = active.length === 1 ? active[0] : undefined
  const bed = drawingArea(m, online)
  const area = p.sheet && !sheetIssue(p.sheet, bed) ? sheetArea(p.sheet) : bed
  const frame = selectionFrame(area, active)

  const idx = p.layers.indexOf(l)
  const unit = p.unit === 'in' ? 25.4 : 1
  const settings = l[l.process]
  const layerObjects = p.objects.filter((o) => o.layer === l.id)
  const kind = artwork(layerObjects)
  const selectionKind = artwork(active)
  const objectKind = obj?.kind === 'image' ? 'image' : 'vector'
  const assigning = obj?.override && tab === 'objects' ? objectKind : kind
  const canCreate =
    (selectionKind === 'image' || selectionKind === 'vector') &&
    active.every((o) => !o.override) &&
    p.layers.length < 64
  const modify = (patch: Partial<Layer>) =>
    change({
      ...p,
      layers: p.layers.map((layer) => (layer.id === l.id ? { ...l, ...patch } : layer)),
    })
  const update = (patch: Partial<Shape>) =>
    change({
      ...p,
      objects: p.objects.map((o) => (selected.includes(o.id) ? { ...o, ...patch } : o)),
    })
  function resize(key: 'width' | 'height', v: number) {
    if (!obj) return
    const value = round(v * unit)
    const other = key === 'width' ? 'height' : 'width'
    if (locked)
      update({ [key]: value, [other]: Math.max(0.001, round((value * obj[other]) / obj[key])) })
    else update({ [key]: value })
  }
  function moveLayer(dest: string) {
    if (dest === ':new') {
      const result = ownLayer(p, active, t)
      if (result && change(result.project)) setLayer(result.layer.id)
      return
    }
    const target = p.layers.find((row) => row.id === dest)
    if (!target || !acceptsSelection(target, selectionKind)) return
    update({ layer: dest })
    if (!p.layers.find((layer) => layer.id === dest)?.visible) select([])
    setLayer(dest)
  }
  function replace(items: Shape[]) {
    const index = new Map(items.map((o) => [o.id, o]))
    change({ ...p, objects: p.objects.map((o) => index.get(o.id) ?? o) })
  }
  function alignSelected(key: string) {
    const aligned = arrange(active, key)
    if (aligned) replace(aligned)
    else notify(t('studioOverlap'), true)
  }
  function choosePreset(row: Entry<Recipe>) {
    if (!row || !fitsArtwork(assigning, row.data.settings.operation)) return
    if (row.data.status === 'illustrative') notify(t('unverifiedPreset'))
    if (obj?.override && tab === 'objects') {
      update({ override: copySettings(row.data, row) })
    } else modify(applyPreset(l, row.data, row))
  }
  function preset(proc: Process) {
    const row = appliedEntry(recipes, proc)
    const changed = row && changedSettings(row, proc)
    const moved =
      row &&
      proc.stock &&
      (proc.preset !== row.name ||
        stockId(proc.stock) !== stockId(row.data) ||
        (proc.stock.revision !== row.revision && changed))
    return (
      <div className="stock-ref">
        <Field label={t('preset')}>
          <select
            value={row?.id ?? (proc.preset ? 'orphan' : '')}
            onChange={(e) => {
              if (e.target.value) choosePreset(recipes.find((r) => r.id === e.target.value)!)
              else if (obj?.override && tab === 'objects')
                update({ override: { ...proc, preset: '', stock: null } })
              else modify({ [l.process]: { ...proc, preset: '', stock: null } })
            }}
          >
            <option value="">{t('custom')}</option>
            {!row && proc.preset && (
              <option value="orphan" disabled>
                {appliedLabel(proc, t)}
              </option>
            )}
            {recipes
              .filter(
                (r) =>
                  row?.id === r.id ||
                  (fitsArtwork(assigning, r.data.settings.operation) &&
                    (tab === 'objects' ||
                      (r.data.settings.operation === 'cut') === (l.process === 'cut'))),
              )
              .map((row) => {
                const match =
                  matched &&
                  fitsArtwork(assigning, row.data.settings.operation) &&
                  compatible(row.data.settings, target, m.profileId, m.revision)
                return (
                  <option key={row.id} value={row.id} disabled={!match}>
                    {row.data.favorite ? '★ ' : ''}
                    {recipeLabel(row.data, t)}
                    {row.data.personal && ' · ' + t('personalLibrary')}
                    {match ? '' : ' · ' + t('incompatible')}
                  </option>
                )
              })}
          </select>
        </Field>
        {proc.stock && <small>{stockLabel(proc.stock, language)}</small>}
        {proc.preset && (
          <small className={!row || changed || moved ? 'caution' : ''}>
            {t(
              !row
                ? 'stockUnavailable'
                : moved
                  ? 'stockUpdated'
                  : changed
                    ? 'stockLocal'
                    : 'overrideInfo',
            )}
          </small>
        )}
        <UpdatePreset
          row={row}
          settings={proc}
          disabled={!matched || invalid || !fitsArtwork(assigning, proc.operation)}
          apply={choosePreset}
        />
        {row &&
          (changed || moved) &&
          fitsArtwork(assigning, row.data.settings.operation) &&
          matched &&
          compatible(row.data.settings, target, m.profileId, m.revision) && (
            <button type="button" className="link" onClick={() => choosePreset(row)}>
              {t('stockAgain')}
            </button>
          )}
      </div>
    )
  }
  const modeSwitch = (
    <div className="switch laser-mode" role="group" aria-label={t('laserMode')}>
      {(['cut', 'engrave'] as const).map((key) => (
        <button
          type="button"
          className={key + '-text'}
          disabled={key === 'cut' && kind === 'image'}
          title={key === 'cut' && kind === 'image' ? t('stockImageOnly') : undefined}
          key={key}
          aria-pressed={l.process === key}
          onClick={() => modify({ process: key })}
        >
          <i className={key} />
          {t(key)}
        </button>
      ))}
    </div>
  )
  const stockWarning = !fitsArtwork(kind, settings.operation) ? (
    <Notice tone="error">
      <div className="stack small-gap">
        {t(kind === 'mixed' ? 'separateHint' : 'error.imageOperation')}
        {kind === 'mixed' && p.layers.length >= 64
          ? t('error.limit')
          : l.visible && (
              <Button
                disabled={invalid}
                onClick={() => {
                  const result = repairLayer(p, l, t)
                  if (result && change(result.project)) {
                    select([])
                    setLayer(result.layer.id)
                    show('layers')
                  }
                }}
              >
                {t(
                  kind === 'mixed'
                    ? 'separateArtwork'
                    : kind === 'image'
                      ? 'repairRaster'
                      : 'repairVector',
                )}
              </Button>
            )}
      </div>
    </Notice>
  ) : kind === 'image' ? (
    <small>{t('stockImageOnly')}</small>
  ) : null
  const quick = active.length > 0 && active.every((o) => o.layer === l.id && !o.override)
  const canSplit =
    quick &&
    active.length < layerObjects.length &&
    l.visible &&
    active.every((o) => o.kind !== 'image')
  function separate() {
    const label = active.length === 1 ? active[0].name : t('layer') + ' ' + (p.layers.length + 1)
    const result = splitProcess(p, l, selected, label)
    if (!result) {
      notify(t(p.layers.length >= 64 ? 'error.limit' : 'splitGroup'), true)
      return
    }
    if (change(result.project)) {
      setLayer(result.layer.id)
      notify(t('splitDone', { layer: label }))
    }
  }
  const affected = layerObjects.filter((o) => !o.override).length
  function layerOptions() {
    show('layers')
    requestAnimationFrame(() =>
      document.querySelector('.inspector .laser-mode')?.scrollIntoView({ block: 'nearest' }),
    )
  }
  return (
    <section tabIndex={-1} className="inspector" aria-label={t('settings')}>
      <div className="switch">
        <button
          aria-pressed={tab === 'layers'}
          onClick={() => {
            nodes.exit()
            show('layers')
          }}
        >
          <Layers />
          {t('layers')}
        </button>
        <button aria-pressed={tab === 'objects'} onClick={() => show('objects')}>
          <Shapes />
          {t('objects')} ({p.objects.length})
        </button>
      </div>
      {tab === 'layers' ? (
        <>
          <div className="layer-list">
            {p.layers.map((row) => (
              <div key={row.id} className={'layer-item ' + (row === l ? 'chosen' : '')}>
                <button
                  className="layer-select"
                  aria-pressed={row === l}
                  onClick={() => {
                    setLayer(row.id)
                    select([])
                  }}
                >
                  <i className={row.process} />
                  <span>
                    <b>{row.name}</b>
                    <small>
                      {t(operationName(row[row.process].operation))} · {row[row.process].power}%
                    </small>
                  </span>
                </button>
                {canOperate && (
                  <IconButton
                    label={t(row.visible ? 'hideLayer' : 'showLayer') + ' · ' + row.name}
                    onClick={() => {
                      change({
                        ...p,
                        layers: p.layers.map((el) =>
                          el === row ? { ...el, visible: !el.visible } : el,
                        ),
                      })
                      select([])
                    }}
                  >
                    {row.visible ? <Eye /> : <EyeOff />}
                  </IconButton>
                )}
              </div>
            ))}
          </div>
          {canOperate && (
            <div className="row small-gap layer-actions">
              <Button variant="ghost" onClick={addLayer} disabled={p.layers.length >= 64}>
                <Plus />
                {t('addLayer')}
              </Button>
              <div className="spacer" />
              <IconButton
                label={t('moveUp')}
                disabled={idx === 0}
                onClick={() => change({ ...p, layers: reorder(p.layers, idx, -1) })}
              >
                <ArrowUp />
              </IconButton>
              <IconButton
                label={t('moveDown')}
                disabled={idx === p.layers.length - 1}
                onClick={() => change({ ...p, layers: reorder(p.layers, idx, 1) })}
              >
                <ArrowDown />
              </IconButton>
              <IconButton
                label={t('delete')}
                onClick={() => {
                  if (p.layers.length <= 1 || layerObjects.length) {
                    notify(t('error.noLayers'), true)
                    return
                  }
                  const rest = p.layers.filter((row) => row !== l)
                  setLayer(rest[0].id)
                  select([])
                  change({ ...p, layers: rest })
                }}
              >
                <Trash2 />
              </IconButton>
            </div>
          )}
          <small>{t('layerOrder')}</small>
          <fieldset
            tabIndex={-1}
            data-studio-jump="process"
            className="stack"
            disabled={!canOperate}
            key={l.id}
          >
            <Field label={t('layerName')}>
              <input
                value={l.name}
                maxLength={96}
                onChange={(e) => modify({ name: e.target.value })}
              />
            </Field>
            {modeSwitch}
            {l.process === 'cut' && (
              <div className="stack small-gap">
                <label className="check">
                  <input
                    type="checkbox"
                    checked={!!l.insideFirst}
                    onChange={(e) => modify({ insideFirst: e.target.checked })}
                  />
                  {t('insideFirst')}
                </label>
                {l.insideFirst && <small>{t('insideHelp')}</small>}
              </div>
            )}
            {layerObjects.some((o) => o.override) && (
              <Notice tone="info">
                {t('mixedSettings')} · {layerObjects.filter((o) => o.override).length}
              </Notice>
            )}
            <Button disabled={!matched || invalid || kind === 'mixed'} onClick={() => pick(true)}>
              <BookOpen />
              {t('stockUse')}
            </Button>
            {stockWarning}
            {preset(settings)}
            <ProcessEditor
              key={l.process}
              settings={settings}
              operations={
                l.process === 'cut' ? ['cut'] : applicableOperations(kind, settings.operation, true)
              }
              update={(s) => modify({ [l.process]: s })}
            />
            {canOperate && (
              <Button disabled={invalid || !matched} onClick={() => savePreset(settings)}>
                <BookmarkPlus />
                {t('savePreset')}
              </Button>
            )}
          </fieldset>
        </>
      ) : nodes.shape ? (
        <NodeEditor project={p} tool={nodes} invalid={invalid} />
      ) : (
        <>
          {quick && (
            <fieldset
              disabled={!canOperate}
              className="quick-layer"
              data-studio-jump="process"
              tabIndex={-1}
              aria-label={t('quickLayer')}
              key={l.id}
            >
              <div className="row small-gap">
                <Layers size={15} />
                <span className="grow">
                  <b>{l.name}</b> ·{' '}
                  {affected === 1 ? t('quickScopeOne') : t('quickScope', { count: affected })}
                </span>
                <IconButton label={t('editLayer')} onClick={layerOptions}>
                  <SlidersHorizontal />
                </IconButton>
              </div>
              {modeSwitch}
              {canSplit && (
                <button
                  type="button"
                  className="link selection-process"
                  title={t('splitHint')}
                  disabled={invalid}
                  onClick={separate}
                >
                  {t(l.process === 'cut' ? 'splitEngrave' : 'splitCut')}
                </button>
              )}
              <QuickMaterial
                layer={l}
                matched={matched}
                kind={kind}
                recipes={recipes}
                choosePreset={choosePreset}
                pick={pick}
                modify={modify}
                invalid={invalid}
              />
              {stockWarning}
              {(!matched || !compatible(settings, target, m.profileId, m.revision)) && (
                <Notice tone="error">{t('incompatible')}</Notice>
              )}
            </fieldset>
          )}
          <div className="row between">
            <b>
              {t('selection')} · {active.length}
            </b>
            <Button
              variant="ghost"
              onClick={() =>
                select(
                  p.objects
                    .filter((o) => p.layers.find((layer) => layer.id === o.layer)?.visible)
                    .map((o) => o.id),
                )
              }
            >
              {t('selectAll')}
            </Button>
          </div>
          <div className="layer-list">
            {p.objects.map((o, i) => {
              const layer = p.layers.find((l) => l.id === o.layer)!
              const proc = effective(o, layer)
              return (
                <div
                  key={o.id}
                  className={'layer-item ' + (selected.includes(o.id) ? 'chosen' : '')}
                >
                  <button
                    className="layer-select"
                    aria-pressed={selected.includes(o.id)}
                    disabled={!layer.visible}
                    onClick={(e) =>
                      select(
                        toggleGroup(
                          visibleShapes(p),
                          selected,
                          o.id,
                          e.shiftKey || e.ctrlKey || e.metaKey,
                        ),
                      )
                    }
                  >
                    <i className={proc.operation === 'cut' ? 'cut' : 'engrave'} />
                    <span>
                      <b>{o.kind === 'text' ? <bdi>{o.text}</bdi> : o.name}</b>
                      <small>
                        {layer.name} · {t(operationName(proc.operation))}
                        {!layer.visible ? ' · ' + t('hidden') : ''}
                      </small>
                    </span>
                  </button>
                  {canOperate && layer.visible && (o.kind === 'text' || isQrArtwork(o)) && (
                    <IconButton
                      label={
                        isQrArtwork(o)
                          ? t('qrEditNamed', { name: o.name })
                          : t('signEdit', { name: o.text })
                      }
                      disabled={invalid}
                      onClick={() => editArtwork(o)}
                    >
                      <Pencil />
                    </IconButton>
                  )}
                  {canOperate && selected.includes(o.id) && (
                    <>
                      <IconButton
                        label={t('moveUp')}
                        disabled={i === 0}
                        onClick={() => change({ ...p, objects: reorder(p.objects, i, -1) })}
                      >
                        <ArrowUp />
                      </IconButton>
                      <IconButton
                        label={t('moveDown')}
                        disabled={i === p.objects.length - 1}
                        onClick={() => change({ ...p, objects: reorder(p.objects, i, 1) })}
                      >
                        <ArrowDown />
                      </IconButton>
                    </>
                  )}
                </div>
              )
            })}
          </div>
          {!active.length ? (
            <p>
              {t('selectHint')} {t('studioDragHelp')}
            </p>
          ) : (
            <fieldset
              tabIndex={-1}
              data-studio-jump="size"
              className="stack"
              disabled={!canOperate}
            >
              <div className="selection-tools">
                <div role="group" aria-label={t('selectionArrange')}>
                  <small>{t('selectionArrange')}</small>
                  <div className="row small-gap">
                    {frame && (
                      <IconButton
                        label={t(area !== bed ? 'sheetCenter' : 'studioCenter')}
                        aria-description={t('studioCenterHelp')}
                        disabled={!frame.fits || invalid || !matched || (!frame.dx && !frame.dy)}
                        onClick={() => change(centered(p, active, area))}
                      >
                        <ScanLine />
                      </IconButton>
                    )}
                    <IconButton
                      label={t('group')}
                      disabled={active.length < 2}
                      onClick={() => group(false)}
                    >
                      <Group />
                    </IconButton>
                    <IconButton
                      label={t('ungroup')}
                      disabled={!active.some((o) => o.group)}
                      onClick={() => group(true)}
                    >
                      <Ungroup />
                    </IconButton>
                  </div>
                </div>
                <div role="group" aria-label={t('selectionCopy')}>
                  <small>{t('selectionCopy')}</small>
                  <div className="row small-gap">
                    <IconButton label={t('copyArtwork')} disabled={invalid} onClick={copyArtwork}>
                      <Copy />
                    </IconButton>
                    <IconButton label={t('duplicate')} disabled={invalid} onClick={duplicate}>
                      <CopyPlus />
                    </IconButton>
                    <IconButton
                      label={t('placeSeries')}
                      disabled={!layoutCopies}
                      onClick={layoutCopies}
                    >
                      <Grid2x2Plus />
                    </IconButton>
                  </div>
                </div>
                <div>
                  <small>{t('delete')}</small>
                  <IconButton label={t('delete')} onClick={remove}>
                    <Trash2 />
                  </IconButton>
                </div>
              </div>
              {frame?.outside && (
                <small className="caution" role="status">
                  {t(
                    area !== bed
                      ? frame.fits
                        ? 'stockOutside'
                        : 'fitStockNotice'
                      : frame.fits
                        ? 'studioOutside'
                        : 'studioOversize',
                  )}
                </small>
              )}
              {frame?.outside && !frame.fits && fitSelection && (
                <Button onClick={fitSelection}>{t(area !== bed ? 'fitStock' : 'shrinkBed')}</Button>
              )}
              {groups > 1 && (
                <div className="row small-gap">
                  {(
                    [
                      ['alignLeft', AlignStartVertical],
                      ['alignCenterX', AlignHorizontalDistributeCenter],
                      ['alignRight', AlignEndVertical],
                      ['alignBottom', AlignEndHorizontal],
                      ['alignCenterY', AlignVerticalDistributeCenter],
                      ['alignTop', AlignStartHorizontal],
                    ] as const
                  ).map(([key, Icon]) => (
                    <IconButton label={t(key)} key={key} onClick={() => alignSelected(key)}>
                      <Icon />
                    </IconButton>
                  ))}
                </div>
              )}
              {active.length > 1 && (
                <BatchTransform
                  key={JSON.stringify([p.unit, selected])}
                  selection={active}
                  layers={p.layers}
                  groups={groups}
                  unit={p.unit}
                  apply={replace}
                  distribute={alignSelected}
                />
              )}
              {obj && (
                <div className="stack" key={obj.id + p.unit}>
                  <h3>
                    {t('editGeometry')} · {p.unit}
                  </h3>
                  <div className="form-grid">
                    {(['x', 'y', 'width', 'height'] as const).map((key) => (
                      <Decimal
                        key={key}
                        label={key === 'x' || key === 'y' ? key.toUpperCase() : t(key)}
                        min={(key === 'width' || key === 'height' ? 0.001 : -10000) / unit}
                        max={(key === 'width' || key === 'height' ? 5000 : 10000) / unit}
                        value={obj[key] / unit}
                        change={(v) => {
                          if (key === 'width' || key === 'height') resize(key, v)
                          else update({ [key]: round(v * unit) })
                        }}
                      />
                    ))}
                  </div>
                  <label className="check">
                    <input
                      type="checkbox"
                      checked={locked}
                      onChange={(e) => lock(e.target.checked)}
                    />
                    {t('lockAspect')}
                  </label>
                  <div className="row">
                    <div className="grow">
                      <Decimal
                        label={t('rotation') + ' (°)'}
                        value={obj.rotation}
                        min={-3600}
                        max={3600}
                        change={(rotation) => update({ rotation })}
                      />
                    </div>
                    <IconButton
                      label={t('mirrorX')}
                      aria-pressed={obj.mirrorX}
                      onClick={() => update({ mirrorX: !obj.mirrorX })}
                    >
                      <FlipHorizontal2 />
                    </IconButton>
                    <IconButton
                      label={t('mirrorY')}
                      aria-pressed={obj.mirrorY}
                      onClick={() => update({ mirrorY: !obj.mirrorY })}
                    >
                      <FlipVertical2 />
                    </IconButton>
                  </div>
                  {obj.kind === 'polygon' && (
                    <Decimal
                      label={t('sides')}
                      value={obj.sides}
                      min={3}
                      max={128}
                      step={1}
                      change={(sides) => update({ sides })}
                    />
                  )}
                  {(obj.kind === 'text' || isQrArtwork(obj)) && (
                    <Button onClick={() => editArtwork(obj)}>
                      {t(isQrArtwork(obj) ? 'qrEdit' : 'editText')}
                    </Button>
                  )}
                  <Field label={t('name')}>
                    <input
                      maxLength={96}
                      value={obj.name}
                      onChange={(e) => update({ name: e.target.value })}
                    />
                  </Field>
                  <NodeEntry object={obj} tool={nodes} disabled={invalid} />
                  {obj.source && (
                    <small>
                      {t('assetName')} · {obj.source}
                    </small>
                  )}
                  {obj.override ? (
                    <>
                      <h3 tabIndex={-1} data-studio-jump="process">
                        {t('objectOverride')}
                      </h3>
                      <Button onClick={() => update({ override: null })}>
                        {t('removeOverride')}
                      </Button>
                      {preset(obj.override)}
                      {fitsArtwork(objectKind, obj.override.operation) ? (
                        <ProcessEditor
                          settings={obj.override}
                          operations={applicableOperations(objectKind, obj.override.operation)}
                          update={(override) => update({ override })}
                        />
                      ) : (
                        <Notice tone="error">
                          {t('layerNeedsOverride')}
                          <Button
                            disabled={invalid}
                            onClick={() =>
                              update({
                                override: newProcess(objectKind === 'image' ? 'raster' : 'line'),
                              })
                            }
                          >
                            {t(objectKind === 'image' ? 'repairRaster' : 'repairVector')}
                          </Button>
                        </Notice>
                      )}
                      <Button
                        disabled={invalid || !matched}
                        onClick={() => savePreset(obj.override!)}
                      >
                        <BookmarkPlus />
                        {t('savePreset')}
                      </Button>
                    </>
                  ) : (
                    <>
                      {!quick && <Button onClick={layerOptions}>{t('editLayer')}</Button>}
                      <Button variant="ghost" onClick={() => update({ override: { ...settings } })}>
                        {t('objectOverride')}
                      </Button>
                    </>
                  )}
                </div>
              )}
              <Field label={t('moveLayer')}>
                <select
                  value={active.every((o) => o.layer === l.id) ? l.id : ''}
                  onChange={(e) => moveLayer(e.target.value)}
                >
                  <option value="" disabled>
                    —
                  </option>
                  {canCreate && <option value=":new">{t('artworkOwnLayer')}</option>}
                  {p.layers.map((layer) => {
                    const fits = acceptsSelection(layer, selectionKind)
                    return (
                      <option key={layer.id} value={layer.id} disabled={!fits}>
                        {layer.name}
                        {fits ? '' : ' · ' + t('layerNeedsProcess')}
                      </option>
                    )
                  })}
                </select>
              </Field>
            </fieldset>
          )}
        </>
      )}
      {picking && (
        <MaterialPicker
          fromLayer={picking === 'copy'}
          rows={recipes}
          layer={l}
          kind={kind}
          close={() => pick(false)}
          apply={modify}
        />
      )}
    </section>
  )
}
