import { useState, useEffect, useCallback } from 'react'
import { Copy, Download, FlaskConical, PenLine, Plus, Star, Trash2, Upload } from 'lucide-react'
import { api, post, jsonFile, loadJson } from '../api/http'
import type { Entry } from '../api/types'
import { useApp } from '../components/context'
import { Button, FileButton, Header, IconButton, Notice, Panel } from '../components/ui'
import { useLang } from '../locales'
import { stamp } from '../utils/format'
import {
  compatible,
  newRecipe,
  newProcess,
  operationName,
  recipeLabel,
} from '../features/studio/model'
import type { Process, Recipe } from '../features/studio/model'
import { RecipeEditor } from '../features/studio/RecipeEditor'
import { Pattern } from '../features/studio/Pattern'
export default function Materials() {
  const { t, language } = useLang()
  const {
    action,
    canOperate,
    status: { machine: m },
  } = useApp()
  const [rows, list] = useState<Entry<Recipe>[]>()
  const [search, find] = useState('')
  const [filter, choose] = useState('')
  const [favorites, toggle] = useState(false)
  const [edit, show] = useState<{ data: Recipe; row?: Entry<Recipe> }>()
  const [test, generate] = useState<{ initial?: Process }>()
  const reload = useCallback(async () => list(await api('/materials')), [])
  useEffect(() => {
    void action(reload)
  }, [action, reload])
  const shown = rows?.filter(
    (r) =>
      (!favorites || r.data.favorite) &&
      (!filter || r.data.settings.operation === filter) &&
      [recipeLabel(r.data, t), r.data.category, r.data.variant, r.data.supplier, r.data.description]
        .join(' ')
        .toLowerCase()
        .includes(search.toLowerCase()),
  )
  const favorite = (r: Entry<Recipe>) =>
    void action(async () => {
      await api('/materials/' + r.id + '?revision=' + r.revision, 'PUT', {
        ...r.data,
        favorite: !r.data.favorite,
      })
      await reload()
    })
  return (
    <>
      <Header title={t('materials')} subtitle={t('presetHelp')}>
        {canOperate && (
          <>
            {m.simulation && (
              <Button onClick={() => generate({})}>
                <FlaskConical />
                {t('testPattern')}
              </Button>
            )}
            <Button
              variant="primary"
              onClick={() => show({ data: newRecipe(newProcess('line'), m.profileId) })}
            >
              <Plus />
              {t('newPreset')}
            </Button>
          </>
        )}
      </Header>
      <Panel>
        <div className="row library-filter">
          <input
            className="grow"
            type="search"
            aria-label={t('search')}
            placeholder={t('search')}
            value={search}
            onChange={(e) => find(e.target.value)}
          />
          <select aria-label={t('process')} value={filter} onChange={(e) => choose(e.target.value)}>
            <option value="">{t('all')}</option>
            {(['cut', 'line', 'fill', 'raster'] as const).map((v) => (
              <option key={v} value={v}>
                {t(operationName(v))}
              </option>
            ))}
          </select>
          <Button aria-pressed={favorites} onClick={() => toggle(!favorites)}>
            <Star />
            {t('favorites')}
          </Button>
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
                  await post('/materials/import', await loadJson(files[0]))
                  await reload()
                }, t('saved'))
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
        {!shown ? (
          <p>{t('loading')}</p>
        ) : !shown.length ? (
          <div className="blank">{t('empty')}</div>
        ) : (
          shown.map((r) => {
            const d = r.data,
              p = d.settings,
              ok = compatible(p, m.profile, m.profileId)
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
                      {d.category} · {d.thickness} mm · {t(d.status)}
                    </small>
                  </div>
                </div>
                <div>
                  <b className={p.operation === 'cut' ? 'cut-text' : 'engrave-text'}>
                    {t(operationName(p.operation))}
                  </b>
                  <small>
                    {p.speed} {p.unit} · {p.power}% · {p.passes}× {p.air ? ' · ' + t('air') : ''}
                  </small>
                  {!ok && <small className="caution">{t('incompatible')}</small>}
                </div>
                <div className="row">
                  {canOperate && (
                    <>
                      {ok && m.simulation && p.operation !== 'raster' && (
                        <IconButton
                          label={t('testPattern')}
                          onClick={() => generate({ initial: p })}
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
                      <IconButton
                        label={t('duplicate')}
                        onClick={() =>
                          show({
                            data: { ...d, name: title.slice(0, 83) + ' (2)', status: 'untested' },
                          })
                        }
                      >
                        <Copy />
                      </IconButton>
                      <IconButton
                        label={t('delete')}
                        onClick={() => {
                          if (confirm(t('confirmDelete', { name: title })))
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
                  {[d.description, d.notes, d.source, stamp(r.updated, language)]
                    .filter(Boolean)
                    .join(' · ')}
                </small>
              </div>
            )
          })
        )}
      </Panel>
      <Notice>{t('materialHint')}</Notice>
      {edit && (
        <RecipeEditor
          initial={edit.data}
          row={edit.row}
          close={() => show(undefined)}
          done={reload}
        />
      )}
      {test && <Pattern initial={test.initial} close={() => generate(undefined)} />}
    </>
  )
}
