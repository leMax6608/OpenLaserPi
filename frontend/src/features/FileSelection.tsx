import { useEffect, useState } from 'react'
import { FolderInput, X } from 'lucide-react'
import { api, post } from '../api/http'
import type { Asset } from '../api/types'
import { useApp } from '../components/context'
import { Button, Field, IconButton, Modal, Notice } from '../components/ui'
import { useLang, describe } from '../locales'

type Selection = Pick<Asset, 'id' | 'name' | 'folder' | 'revision'>
type Proposal = {
  id: string
  status: 'ready' | 'unchanged' | 'missing' | 'stale' | 'name' | 'collision'
  suggestion: string
}
const maximum = 250

export function useFileSelection(
  page: Selection[],
  folders: string[],
  busy: boolean,
  reload: () => void,
) {
  const { t } = useLang()
  const {
    online,
    canOperate,
    notify,
    user,
    status: { instance },
  } = useApp()
  const [selected, select] = useState<Selection[]>([])
  const [editing, edit] = useState(false)
  useEffect(() => {
    select([])
    edit(false)
  }, [user.id, instance, canOperate])
  const keys = new Set(selected.map((item) => item.id))
  const all = page.length > 0 && page.every((item) => keys.has(item.id))
  function toggle(items: Selection[], add: boolean) {
    const ids = new Set(items.map((item) => item.id))
    const next = add
      ? [...selected, ...items.filter((item) => !keys.has(item.id))]
      : selected.filter((item) => !ids.has(item.id))
    if (next.length > maximum) return notify(t('fileBatchLimit', { count: maximum }), true)
    select(next)
  }
  return {
    selector: (item: Selection) =>
      canOperate && (
        <input
          type="checkbox"
          checked={keys.has(item.id)}
          disabled={busy}
          onChange={(event) => toggle([item], event.target.checked)}
          aria-label={t('galleryPick', { name: item.name, folder: item.folder || t('rootFolder') })}
        />
      ),
    actions: canOperate && (!!page.length || !!selected.length) && (
      <div className="row file-selection">
        {!!page.length && (
          <label className="row">
            <input
              type="checkbox"
              disabled={busy}
              checked={all}
              onChange={(event) => toggle(page, event.target.checked)}
            />
            {t('movePage')}
          </label>
        )}
        {!!selected.length && (
          <>
            <Button onClick={() => edit(true)} disabled={!online || busy}>
              <FolderInput />
              {t('moveSelected', { count: selected.length })}
            </Button>
            <Button variant="ghost" onClick={() => select([])}>
              {t('moveClear')}
            </Button>
          </>
        )}
      </div>
    ),
    modal: canOperate && editing && (
      <MoveFiles
        items={selected}
        folders={folders}
        close={(done) => {
          edit(false)
          if (done) {
            select([])
            reload()
          }
        }}
      />
    ),
  }
}

function MoveFiles({
  items,
  folders,
  close,
}: {
  items: Selection[]
  folders: string[]
  close: (done?: boolean) => void
}) {
  const { t } = useLang()
  const {
    action,
    online,
    status: { catalogRevision, instance },
  } = useApp()
  const [chosen, select] = useState(items)
  const [folder, target] = useState('*')
  const [names, rename] = useState<Record<string, string>>({})
  const [saving, wait] = useState(false)
  const [attempt, retry] = useState(0)
  const body = JSON.stringify({
    folder,
    items: chosen.map(({ id, name, revision }) => ({ id, revision, name: names[id] ?? name })),
  })
  const key = [body, catalogRevision, instance, attempt].join('/')
  const [result, set] = useState<{ key: string; rows?: Proposal[]; error?: unknown }>()
  const available = folder === '' || folders.includes(folder)
  useEffect(() => {
    set(undefined)
    if (!online || !available || !chosen.length || saving) return
    const c = new AbortController()
    const timer = setTimeout(() => {
      void api<Proposal[]>(
        '/files/move/check',
        'POST',
        JSON.parse(body),
        AbortSignal.any([c.signal, AbortSignal.timeout(15000)]),
      )
        .then((rows) => {
          if (!c.signal.aborted) set({ key, rows })
        })
        .catch((error) => {
          if (!c.signal.aborted) set({ key, error })
        })
    }, 200)
    return () => {
      clearTimeout(timer)
      c.abort()
    }
  }, [key, body, online, available, chosen.length, saving])
  const rows = result?.key === key ? result.rows : undefined
  const error = result?.key === key ? result.error : undefined
  const suggestions = rows?.filter((row) => row.suggestion)
  const ready = rows?.filter((row) => row.status === 'ready').length ?? 0
  const conflicts = rows?.filter((row) => !['ready', 'unchanged'].includes(row.status)).length ?? 0
  const valid =
    !!ready && !conflicts && online && !saving && available && rows?.length === chosen.length
  async function apply() {
    if (!valid) return
    wait(true)
    const success = await action(
      async () => {
        await post('/files/move/apply', JSON.parse(body))
      },
      t('moveDone', { count: ready }),
    )
    if (success) close(true)
    else {
      retry((n) => n + 1)
      wait(false)
    }
  }
  return (
    <Modal
      title={t('moveSelected', { count: chosen.length })}
      close={() => close()}
      requireAction={saving}
      wide
    >
      <Field label={t('moveFolder')} help={t('moveReviewHint')}>
        <select
          value={folder}
          disabled={saving}
          onChange={(event) => {
            target(event.target.value)
            rename({})
          }}
        >
          <option value="*" disabled>
            {t('moveChooseFolder')}
          </option>
          <option value="">{t('rootFolder')}</option>
          {folders.map((name) => (
            <option key={name}>{name}</option>
          ))}
        </select>
      </Field>
      {!online ? (
        <Notice>{t('offline')}</Notice>
      ) : !available && folder !== '*' ? (
        <Notice>{t('error.notFound')}</Notice>
      ) : error ? (
        <div className="row">
          <Notice tone="error" alert>
            {describe(error, t)}
          </Notice>
          <Button onClick={() => retry((n) => n + 1)}>{t('retry')}</Button>
        </div>
      ) : (
        available && (
          <div className="row between">
            <strong role="status">
              {rows
                ? t('moveSummary', { ready, conflicts, skip: chosen.length - ready - conflicts })
                : t('loading')}
            </strong>
            {!!suggestions?.length && (
              <Button
                disabled={saving}
                onClick={() =>
                  rename({
                    ...names,
                    ...Object.fromEntries(suggestions.map((row) => [row.id, row.suggestion])),
                  })
                }
              >
                {t('moveResolve')}
              </Button>
            )}
          </div>
        )
      )}
      <div className="move-list">
        {chosen.map((file, index) => {
          const row = rows?.[index]
          const skip = folder === file.folder
          return (
            <div key={file.id} className="move-entry">
              <div>
                <small>
                  {file.folder || t('rootFolder')} · {file.name}
                </small>
                {available && !skip && (
                  <input
                    aria-label={t('moveName', { name: file.name })}
                    disabled={saving}
                    maxLength={150}
                    value={names[file.id] ?? file.name}
                    onChange={(event) => rename({ ...names, [file.id]: event.target.value })}
                  />
                )}
                {row && row.status !== 'ready' && (
                  <small className={skip ? '' : 'caution'}>{t('moveStatus.' + row.status)}</small>
                )}
                {row?.suggestion && (
                  <button
                    className="link"
                    disabled={saving}
                    onClick={() => rename({ ...names, [file.id]: row.suggestion })}
                  >
                    {t('moveUse', { name: row.suggestion })}
                  </button>
                )}
              </div>
              <IconButton
                label={t('moveExclude', { name: file.name })}
                disabled={saving || chosen.length === 1}
                onClick={() => select(chosen.filter((item) => item.id !== file.id))}
              >
                <X />
              </IconButton>
            </div>
          )
        })}
      </div>
      <div className="row end">
        <Button disabled={saving} onClick={() => close()}>
          {t('cancel')}
        </Button>
        <Button disabled={!valid} variant="primary" onClick={() => void apply()}>
          {t('moveApply', { count: ready })}
        </Button>
      </div>
    </Modal>
  )
}
