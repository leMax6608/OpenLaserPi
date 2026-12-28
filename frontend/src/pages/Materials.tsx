import { useState } from 'react'
import {
  Copy,
  Download,
  FlaskConical,
  History,
  PenLine,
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
  profileChanged,
  copySettings,
  newRecipe,
  newProcess,
  operationName,
  recipeLabel,
} from '../features/studio/model'
import type { Process, Recipe } from '../features/studio/model'
import { RecipeImport } from '../features/studio/RecipeImport'
import { RecipeHistory } from '../features/studio/RecipeHistory'
import { RecipeEditor } from '../features/studio/RecipeEditor'
import { usePresets } from '../features/studio/usePresets'
import { MaterialSet } from '../features/studio/MaterialSet'
import { matchesMaterial, stockLabel, stockNumber } from '../features/studio/materials'
import { Pattern } from '../features/studio/Pattern'
export default function Materials() {
  const { t, language } = useLang()
  const {
    action,
    canOperate,
    status: { machine: m },
  } = useApp()
  const { rows, reload } = usePresets()
  const [search, find] = useState('')
  const [filter, choose] = useState('')
  const [favorites, toggle] = useState(false)
  const [thickness, selectThickness] = useState('')
  const [library, pickLibrary] = useState('')
  const [match, compatibleOnly] = useState(false)
  const [incoming, inspect] = useState<Recipe[]>()
  const [newStock, create] = useState(false)
  const [versions, history] = useState<string>()
  const [edit, show] = useState<{ data: Recipe; row?: Entry<Recipe> }>()
  const [test, generate] = useState<{ initial?: Process }>()
  const shown = rows?.filter(
    (r) =>
      (!favorites || r.data.favorite) &&
      (!library || !!r.data.personal === (library === 'personal')) &&
      (!filter || r.data.settings.operation === filter) &&
      (!thickness || r.data.thickness === Number(thickness)) &&
      (!match || compatible(r.data.settings, m.profile, m.profileId, m.revision)) &&
      matchesMaterial(r.data, search, t),
  )
  function reveal(scope = '', thickness = '') {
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
            <Button
              title={t('stockSingleDescription')}
              onClick={() => show({ data: newRecipe(newProcess('line'), m.profileId, m.revision) })}
            >
              <Plus />
              {t('newPreset')}
            </Button>
            <Button variant="primary" onClick={() => create(true)} disabled={!rows}>
              <Plus />
              {t('stockNew')}
            </Button>
          </>
        )}
      </Header>
      <Panel>
        <div className="stock-fields">
          <input
            className="grow"
            type="search"
            aria-label={t('search')}
            placeholder={t('stockQuery')}
            value={search}
            onChange={(e) => find(e.target.value)}
          />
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
        </div>
        <div className="row between">
          <div className="row">
            <label className="check">
              <input
                type="checkbox"
                checked={match}
                onChange={(e) => compatibleOnly(e.target.checked)}
              />
              {t('stockAvailable')}
            </label>
            <Button aria-pressed={favorites} onClick={() => toggle(!favorites)}>
              <Star />
              {t('favorites')}
            </Button>
          </div>
          <div className="row">
            {canOperate && (
              <FileButton
                label={
                  <>
                    <Upload />
                    {t('import')}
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
              {t('export')}
            </Button>
          </div>
        </div>
        {!shown ? (
          <p>{t('loading')}</p>
        ) : !shown.length ? (
          <div className="blank">{t('empty')}</div>
        ) : (
          shown.map((r) => {
            const d = r.data,
              p = d.settings,
              ok = compatible(p, m.profile, m.profileId, m.revision)
            const title = recipeLabel(d, t)
            return (
              <div className="library-line" key={r.id}>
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
                    <small>
                      {stockLabel(d, language)} ·{' '}
                      {t(d.personal ? 'personalLibrary' : 'workshopLibrary')} · {t(d.status)}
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
                    {stockNumber(p.speed, language)} {p.unit} · {stockNumber(p.power, language)}% ·{' '}
                    {p.passes}× {p.air ? ' · ' + t('air') : ''}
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
                <div className="row">
                  {canOperate && (
                    <>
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
                              name: title.slice(0, 83) + ' (2)',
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
                <small className="full">
                  {[d.supplier, d.description, d.notes, d.source, stamp(r.updated, language)]
                    .filter(Boolean)
                    .join(' · ')}
                </small>
              </div>
            )
          })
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
      {newStock && rows && (
        <MaterialSet
          rows={rows}
          close={() => create(false)}
          done={async (saved) => {
            reveal('', String(saved[0].data.thickness))
            await reload()
          }}
        />
      )}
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
            show({ data: { ...data, name: data.name.slice(0, 83) + ' (2)' } })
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
