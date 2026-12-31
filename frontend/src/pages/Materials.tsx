import { Fragment, useState } from 'react'
import {
  Copy,
  Download,
  FlaskConical,
  History,
  NotebookPen,
  Columns2,
  ListFilter,
  PenLine,
  PenTool,
  Plus,
  Star,
  Trash2,
  Upload,
} from 'lucide-react'
import { api, post, jsonFile, loadJson } from '../api/http'
import type { Entry } from '../api/types'
import { readyForWork } from '../features/usb/review'
import { useApp } from '../components/context'
import { Button, FileButton, Header, IconButton, Notice, Panel } from '../components/ui'
import { useLang } from '../locales'
import { stamp } from '../utils/format'
import {
  compatible,
  newDesign,
  applyPreset,
  profileChanged,
  copySettings,
  newRecipe,
  newProcess,
  operationName,
  recipeLabel,
} from '../features/studio/model'
import type { Process, Recipe } from '../features/studio/model'
import { RecipeImport } from '../features/studio/RecipeImport'
import { MaterialTests } from '../features/studio/MaterialTests'
import { MaterialCompare } from '../features/studio/MaterialCompare'
import { RecipeHistory } from '../features/studio/RecipeHistory'
import { RecipeEditor } from '../features/studio/RecipeEditor'
import { copiedName } from '../features/studio/projectList'
import { usePresets } from '../features/studio/usePresets'
import { MaterialSet } from '../features/studio/MaterialSet'
import { matchesMaterial, stockLabel, stockNumber } from '../features/studio/materials'
import { beginDraft } from '../features/studio/drafts'
import { activeProfile, selectedBinding } from '../features/studio/target'
import '../features/studio/materials.css'
import { Pattern } from '../features/studio/Pattern'
export default function Materials() {
  const { t, language } = useLang()
  const {
    action,
    online,
    user,
    path,
    studio,
    navigate,
    notify,
    canOperate,
    status: { machine: m, instance },
  } = useApp()
  const { rows, lastRows, reload, current, failed } = usePresets()
  const profile = activeProfile(m)
  function draw(row: Entry<Recipe>) {
    if (
      !canOperate ||
      !current ||
      row.data.status === 'illustrative' ||
      !compatible(row.data.settings, profile, m.profileId, m.revision)
    )
      return
    const base = newDesign(t, m.profileId)
    const project = {
      ...base,
      name: row.data.name,
      machineBinding: selectedBinding(m),
      layers: [applyPreset(base.layers[0], row.data, row)],
    }
    try {
      navigate(beginDraft(sessionStorage, studio, user.id, instance, project))
    } catch {
      notify(t('stockDraftFailed'), true)
    }
  }
  const [search, find] = useState('')
  const [filter, choose] = useState('')
  const [favorites, toggle] = useState(false)
  const [thickness, selectThickness] = useState('')
  const [library, pickLibrary] = useState('')
  const [match, compatibleOnly] = useState(false)
  const [expanded, expand] = useState(false)
  const count = [filter, thickness, library, match].filter(Boolean).length
  const [incoming, inspect] = useState<Recipe[]>()
  const [newStock, create] = useState(false)
  const [results, journal] = useState<Entry<Recipe>>()
  const [chosen, pair] = useState<string[]>([])
  const [compare, display] = useState(false)
  const [focused, focus] = useState(path.split('/')[1] ?? '')
  const candidates = chosen
    .map((id) => rows?.find((row) => row.id === id))
    .filter(
      (row): row is Entry<Recipe> =>
        !!row && compatible(row.data.settings, profile, m.profileId, m.revision),
    )
  const [versions, history] = useState<string>()
  const [edit, show] = useState<{ data: Recipe; row?: Entry<Recipe> }>()
  const [test, generate] = useState<{ initial?: Process }>()
  const shown = rows
    ?.filter(
      (r) =>
        (!focused || r.id === focused) &&
        (!favorites || r.data.favorite) &&
        (!library || !!r.data.personal === (library === 'personal')) &&
        (!filter || r.data.settings.operation === filter) &&
        (!thickness || r.data.thickness === Number(thickness)) &&
        (!match || compatible(r.data.settings, profile, m.profileId, m.revision)) &&
        matchesMaterial(r.data, search, t),
    )
    .sort(
      (a, b) => Number(a.data.status === 'illustrative') - Number(b.data.status === 'illustrative'),
    )
  function reveal(scope = '', thickness = '') {
    if (focused) {
      focus('')
      navigate('materials')
    }
    pickLibrary(scope)
    choose('')
    find('')
    toggle(false)
    compatibleOnly(false)
    selectThickness(thickness)
  }
  const favorite = (r: Entry<Recipe>) =>
    void action(async () => {
      await api('/materials/' + r.id + '/favorite', 'PUT', {
        favorite: !r.data.favorite,
      })
      await reload()
    })
  return (
    <>
      <Header title={t('materials')} subtitle={t('presetHelp')}>
        {canOperate && (
          <>
            {(m.simulation || readyForWork(m)) && (
              <Button onClick={() => generate({})}>
                <FlaskConical />
                {t('testPattern')}
              </Button>
            )}
            <div className="preset-action">
              <Button
                title={t('stockSingleDescription')}
                onClick={() =>
                  show({ data: newRecipe(newProcess('line'), m.profileId, m.revision) })
                }
              >
                <Plus />
                {t('newPreset')}
              </Button>
              <small>{t('presetExample')}</small>
            </div>
            <div className="preset-action">
              <Button variant="primary" onClick={() => create(true)} disabled={!rows}>
                <Plus />
                {t('stockNew')}
              </Button>
              <small>{t('materialExample')}</small>
            </div>
          </>
        )}
      </Header>
      <Panel className="material-library">
        <div className="material-toolbar">
          <input
            className="grow"
            type="search"
            aria-label={t('search')}
            placeholder={t('stockQuery')}
            value={search}
            onChange={(e) => find(e.target.value)}
          />

          <Button
            aria-pressed={favorites}
            aria-label={t('favorites')}
            onClick={() => toggle(!favorites)}
          >
            <Star fill={favorites ? 'currentColor' : 'none'} />
            <span>{t('favorites')}</span>
          </Button>
          <Button
            className="stock-toggle"
            aria-expanded={expanded}
            aria-controls="material-filters"
            onClick={() => expand(!expanded)}
          >
            <ListFilter /> {t('stockFilters')}
            {count > 0 && ' (' + count + ')'}
          </Button>
          {canOperate && (
            <FileButton
              accessibleName={t('import')}
              label={
                <>
                  <Upload />
                  <span>{t('import')}</span>
                </>
              }
              accept=".json"
              choose={(files) =>
                void action(async () => {
                  const response = await post<{ presets: Recipe[] }>(
                    '/materials/inspect',
                    await loadJson(files[0]),
                  )
                  inspect(response.presets)
                })
              }
            />
          )}
          <Button
            aria-label={t('export')}
            disabled={!shown?.length}
            onClick={() => {
              for (let i = 0; shown && i < shown.length; i += 100)
                jsonFile(
                  { version: 1, presets: shown.slice(i, i + 100).map((r) => r.data) },
                  'openlaserpi-presets-' + (1 + i / 100),
                )
            }}
          >
            <Download />
            <span>{t('export')}</span>
          </Button>
        </div>
        <div id="material-filters" className="stock-fields" data-expanded={expanded}>
          <select
            aria-label={t('stockAnyThickness')}
            value={thickness}
            onChange={(e) => selectThickness(e.target.value)}
          >
            <option value="">{t('stockAnyThickness')}</option>
            {[...new Set((rows ?? []).map((r) => r.data.thickness))]
              .sort((a, b) => a - b)
              .map((n) => (
                <option value={n} key={n}>
                  {stockNumber(n, language)} mm
                </option>
              ))}
          </select>
          <select
            aria-label={t('materialLibrary')}
            value={library}
            onChange={(e) => pickLibrary(e.target.value)}
          >
            <option value="">{t('materialAllLibraries')}</option>
            <option value="personal">{t('personalLibrary')}</option>
            <option value="workshop">{t('workshopLibrary')}</option>
          </select>
          <select aria-label={t('process')} value={filter} onChange={(e) => choose(e.target.value)}>
            <option value="">{t('all')}</option>
            {(['cut', 'line', 'fill', 'raster'] as const).map((v) => (
              <option key={v} value={v}>
                {t(operationName(v))}
              </option>
            ))}
          </select>
          <label className="check">
            <input
              type="checkbox"
              checked={match}
              onChange={(e) => compatibleOnly(e.target.checked)}
            />
            {t('stockAvailable')}
          </label>
        </div>
        {!!chosen.length && (
          <div className="row between compare-tools">
            <small>{t('comparePick', { count: candidates.length })}</small>
            <Button variant="ghost" onClick={() => pair([])}>
              {t('moveClear')}
            </Button>
            <Button disabled={candidates.length !== 2} onClick={() => display(true)}>
              <Columns2 />
              {t('comparePresets')}
            </Button>
          </div>
        )}
        {!!(count || search || favorites || focused) && rows && (
          <div className="row between">
            <small role="status">
              {t('stockFound', { count: shown?.length ?? 0, total: rows.length })}
            </small>
            <button type="button" className="link" onClick={() => reveal()}>
              {t('clearStockFilters')}
            </button>
          </div>
        )}
        {failed || !online ? (
          <Notice tone="warning">
            <div className="row wrap">
              {t('stockNotCurrent')}
              {online && <Button onClick={() => void action(reload)}>{t('retry')}</Button>}
            </div>
          </Notice>
        ) : !shown ? (
          <p>{t('loading')}</p>
        ) : !shown.length ? (
          <div className="blank stack">
            {t('empty')}
            {canOperate && !!search.trim() && (
              <Button onClick={() => create(true)}>
                <Plus />
                {t('stockCreateSearch')}
              </Button>
            )}
          </div>
        ) : (
          <div className="material-rows">
            {shown.map((r, index) => {
              const d = r.data,
                p = d.settings,
                ok = compatible(p, profile, m.profileId, m.revision)
              const title = recipeLabel(d, t)
              return (
                <Fragment key={r.id}>
                  {(!index ||
                    (d.status === 'illustrative' &&
                      shown[index - 1].data.status !== 'illustrative')) && (
                    <h3 className="material-group">
                      {t(d.status === 'illustrative' ? 'exampleGroup' : 'presetGroup')}
                    </h3>
                  )}
                  <div
                    className={
                      'library-line' + (d.status === 'illustrative' ? ' illustrative' : '')
                    }
                  >
                    <div className="row">
                      {canOperate && (
                        <IconButton
                          label={t('favorite') + ' · ' + title}
                          aria-pressed={d.favorite}
                          onClick={() => favorite(r)}
                        >
                          <Star fill={d.favorite ? 'currentColor' : 'none'} />
                        </IconButton>
                      )}
                      <div className="grow">
                        <b>{title}</b>
                        {d.status === 'illustrative' && (
                          <span className="example-tag">{t('illustrative')}</span>
                        )}
                        <small>
                          {stockLabel(d, language)} ·{' '}
                          {t(d.personal ? 'personalLibrary' : 'workshopLibrary')}{' '}
                          {d.status !== 'illustrative' && ' · ' + t(d.status)}
                          {p.profileId &&
                            ' · ' + t('processRevision', { number: p.profileRevision ?? 1 })}
                        </small>
                      </div>
                    </div>
                    <div>
                      <b className={p.operation === 'cut' ? 'cut-text' : 'engrave-text'}>
                        {t(operationName(p.operation))}
                      </b>
                      <small>
                        {stockNumber(p.speed, language)} {p.unit} · {stockNumber(p.power, language)}
                        % · {p.passes}× {p.air ? ' · ' + t('air') : ''}
                      </small>
                      {!ok && (
                        <small className="caution">
                          {t(
                            profileChanged(p, m.profileId, m.revision)
                              ? 'processOutdated'
                              : 'incompatible',
                          )}
                        </small>
                      )}
                    </div>
                    <div className="row stock-tools">
                      <IconButton
                        label={t('testResults') + ' · ' + title}
                        onClick={() => journal(r)}
                      >
                        <NotebookPen />
                      </IconButton>
                      {canOperate && (
                        <>
                          {ok && d.status !== 'illustrative' && (
                            <Button
                              className="stock-draw"
                              aria-label={t('stockDraw') + ' · ' + title}
                              title={t('stockDrawHint')}
                              disabled={!current}
                              onClick={() => draw(r)}
                            >
                              <PenTool />
                              {t('stockDraw')}
                            </Button>
                          )}
                          {ok && (m.simulation || readyForWork(m)) && p.operation !== 'raster' && (
                            <IconButton
                              label={t('patternLaunch', { name: title })}
                              onClick={() => generate({ initial: copySettings(d, r) })}
                            >
                              <FlaskConical />
                            </IconButton>
                          )}
                          <IconButton
                            label={t('edit') + ' · ' + title}
                            onClick={() => show({ data: d, row: r })}
                          >
                            <PenLine />
                          </IconButton>
                          {r.revision > 1 && (
                            <IconButton
                              label={t('materialHistory') + ' · ' + title}
                              onClick={() => history(r.id)}
                            >
                              <History />
                            </IconButton>
                          )}
                          <IconButton
                            label={t('duplicate')}
                            onClick={() =>
                              show({
                                data: {
                                  ...d,
                                  personal: true,
                                  name: copiedName(title, rows ?? []),
                                  status: 'untested',
                                },
                              })
                            }
                          >
                            <Copy />
                          </IconButton>
                          <IconButton
                            label={t('delete')}
                            onClick={() => {
                              if (confirm(t('materialDeleteHistory', { name: title })))
                                void action(async () => {
                                  await api(
                                    '/studio/materials/' + r.id + '?revision=' + r.revision,
                                    'DELETE',
                                  )
                                  await reload()
                                })
                            }}
                          >
                            <Trash2 />
                          </IconButton>
                        </>
                      )}
                      <IconButton
                        label={t('download')}
                        onClick={() => jsonFile({ version: 1, presets: [d] }, title)}
                      >
                        <Download />
                      </IconButton>
                    </div>
                    <div className="row full material-meta">
                      {ok && (
                        <label className="check">
                          <input
                            type="checkbox"
                            checked={chosen.includes(r.id)}
                            disabled={!chosen.includes(r.id) && candidates.length >= 2}
                            aria-label={t('compareOne', { name: title })}
                            onChange={(event) =>
                              pair(
                                event.target.checked
                                  ? [...candidates.map((item) => item.id), r.id]
                                  : chosen.filter((id) => id !== r.id),
                              )
                            }
                          />
                          {t('compareShort')}
                        </label>
                      )}
                      <small className="grow">
                        {[d.supplier, d.description, d.notes, d.source, stamp(r.updated, language)]
                          .filter(Boolean)
                          .join(' · ')}
                      </small>
                    </div>
                  </div>
                </Fragment>
              )
            })}
          </div>
        )}
      </Panel>
      <Notice>{t('materialHint')}</Notice>
      {incoming && (
        <RecipeImport
          rows={incoming}
          close={() => inspect(undefined)}
          done={async (personal) => {
            reveal(personal ? 'personal' : 'workshop')
            await reload()
          }}
        />
      )}
      {newStock && lastRows && (
        <MaterialSet
          search={search}
          filter={thickness}
          rows={lastRows}
          close={() => create(false)}
          done={async (saved) => {
            reveal('', String(saved[0].data.thickness))
            await reload()
          }}
        />
      )}
      {compare && candidates.length === 2 && (
        <MaterialCompare pair={candidates} close={() => display(false)} />
      )}
      {results && <MaterialTests row={results} close={() => journal(undefined)} />}
      {versions && (
        <RecipeHistory
          id={versions}
          revision={rows?.find((r) => r.id === versions)?.revision}
          close={() => history(undefined)}
          refresh={async () => {
            reveal()
            await reload()
          }}
          copy={(data) => {
            history(undefined)
            show({ data: { ...data, name: copiedName(data.name, rows ?? []) } })
          }}
        />
      )}
      {edit && (
        <RecipeEditor
          initial={edit.data}
          row={edit.row}
          close={() => show(undefined)}
          done={async (saved) => {
            if (!edit.row) reveal('', String(saved.data.thickness))
            await reload()
          }}
        />
      )}
      {test && <Pattern reload={reload} initial={test.initial} close={() => generate(undefined)} />}
    </>
  )
}
