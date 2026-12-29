import { useLayoutEffect, useRef, useState } from 'react'
import { api } from '../../api/http'
import type { Entry } from '../../api/types'
import { useApp } from '../../components/context'
import { Button, Modal, Notice } from '../../components/ui'
import { useLang } from '../../locales'
import { changedSettings, stockId } from './materials'
import { compatible, type Process, type Recipe } from './model'
import { PresetChanges } from './RecipeHistory'
import { activeProfile } from './target'

type Row = Entry<Recipe>
type Props = {
  row?: Row
  settings: Process
  disabled: boolean
  apply: (row: Row) => void
}

function canEdit(row: Row, settings: Process) {
  const { data } = row
  const source = settings.stock
  const original = data.settings
  return (
    data.personal &&
    data.status !== 'illustrative' &&
    source?.id === row.id &&
    source.revision === row.revision &&
    stockId(source) === stockId(data) &&
    settings.preset === row.name &&
    (original.operation === 'cut') === (settings.operation === 'cut') &&
    original.profileId === settings.profileId &&
    original.profileRevision === settings.profileRevision &&
    original.protocol === settings.protocol &&
    original.module === settings.module &&
    changedSettings(row, settings)
  )
}

export function UpdatePreset({ row, settings, disabled, apply }: Props) {
  const { t } = useLang()
  const {
    action,
    canOperate,
    online,
    status: { machine, instance },
  } = useApp()
  const scope = JSON.stringify([instance, machine.profileId, machine.revision])
  const [review, show] = useState<{ row: Row; settings: Process; scope: string }>()
  const [busy, wait] = useState(false)
  const latest = useRef<{ scope: string; settings: Process; apply: Props['apply'] } | null>(null)
  useLayoutEffect(() => {
    latest.current = { scope, settings, apply }
    return () => {
      latest.current = null
    }
  }, [scope, settings, apply])
  const editable = canOperate && row && canEdit(row, settings)
  const blocked =
    disabled ||
    !online ||
    !compatible(settings, activeProfile(machine), machine.profileId, machine.revision)
  if (!review) {
    return editable ? (
      <button
        type="button"
        className="link"
        disabled={blocked}
        onClick={() => show({ row, settings, scope })}
      >
        {t('stockEdit')}
      </button>
    ) : null
  }
  const changed =
    !editable ||
    review.settings !== settings ||
    review.scope !== scope ||
    row.id !== review.row.id ||
    row.revision !== review.row.revision
  const next: Recipe = {
    ...review.row.data,
    status: 'untested',
    settings: { ...review.settings, preset: '', stock: null },
  }
  const save = async () => {
    if (busy || changed || blocked) return
    wait(true)
    await action(async () => {
      const updated = await api<Row>(
        '/materials/' + review.row.id + '?revision=' + review.row.revision,
        'PUT',
        { ...next, favorite: undefined },
      )
      // A catalog refresh can arrive before the save response. Never apply
      // that response to a different layer, process or machine.
      const current = latest.current
      if (current?.settings === review.settings && current.scope === review.scope)
        current.apply(updated)
      show(undefined)
    }, t('saved'))
    wait(false)
  }
  return (
    <Modal title={t('stockEdit')} close={() => show(undefined)} requireAction={busy}>
      <div className="stack">
        <strong>{next.name}</strong>
        <PresetChanges current={review.row.data} prior={next} profiles={[]} updating />
        <small>{t('stockEditNote')}</small>
        {changed && !busy && <Notice tone="warning">{t('materialChanged')}</Notice>}
        <div className="row end">
          <Button disabled={busy} onClick={() => show(undefined)}>
            {t('cancel')}
          </Button>
          <Button
            variant="primary"
            disabled={busy || changed || blocked}
            onClick={() => void save()}
          >
            {t('stockEditSave')}
          </Button>
        </div>
      </div>
    </Modal>
  )
}
