import { RecipeVisibility } from './RecipeVisibility'
import { useEffect, useState } from 'react'
import { useApp } from '../../components/context'
import { Button, Field, Modal, Notice } from '../../components/ui'
import { Decimal } from '../../components/Decimal'
import { api } from '../../api/http'
import type { Entry, Profile } from '../../api/types'
import { useLang } from '../../locales'
import { ProcessEditor } from './ProcessEditor'
import { profileChanged, type Recipe } from './model'

export function RecipeEditor({
  initial,
  row,
  close,
  done,
}: {
  initial: Recipe
  row?: Entry<Recipe>
  close: () => void
  done?: (row: Entry<Recipe>) => Promise<void>
}) {
  const { t } = useLang()
  const {
    action,
    status: { machine: m, profilesRevision, instance },
  } = useApp()
  const [data, set] = useState(initial)
  const [profiles, list] = useState<Entry<Profile>[]>([])
  const [busy, wait] = useState(false)
  useEffect(() => {
    let current = true
    void action(async () => {
      const result = await api<Entry<Profile>[]>('/profiles')
      if (current) list(result)
    })
    return () => {
      current = false
    }
  }, [action, profilesRevision, instance])
  const patch = (p: Partial<Recipe>) => {
    const affectsTest = ['category', 'variant', 'thickness', 'supplier', 'settings'].some(
      (field) => field in p,
    )
    set({
      ...data,
      ...p,
      status: affectsTest && data.status === 'tested' ? 'untested' : (p.status ?? data.status),
    })
  }
  const settings = data.settings
  const selected = profiles.find((r) => r.id === settings.profileId)
  const profile = selected?.data
  const stale =
    !!settings.profileId && (!selected || profileChanged(settings, selected.id, selected.revision))
  const save = async () => {
    if (busy || stale) return
    wait(true)
    await action(async () => {
      const entry = await api<Entry<Recipe>>(
        row ? '/materials/' + row.id + '?revision=' + row.revision : '/materials',
        row ? 'PUT' : 'POST',
        row && row.data.favorite === data.favorite ? { ...data, favorite: undefined } : data,
      )
      await done?.(entry)
      close()
    }, t('saved'))
    wait(false)
  }
  return (
    <Modal title={t(row ? 'editPreset' : 'newPreset')} close={close} wide>
      <form
        className="stack"
        onSubmit={(e) => {
          e.preventDefault()
          void save()
        }}
      >
        <div className="two-col">
          <div className="stack">
            <h3>{t('spec')}</h3>
            <Field label={t('name')}>
              <input
                required
                maxLength={96}
                value={data.name}
                onChange={(e) => patch({ name: e.target.value })}
              />
            </Field>
            <div className="form-grid">
              <Field label={t('category')}>
                <input
                  required
                  maxLength={96}
                  value={data.category}
                  onChange={(e) => patch({ category: e.target.value })}
                />
              </Field>
              <Field label={t('variant')}>
                <input
                  maxLength={96}
                  value={data.variant}
                  onChange={(e) => patch({ variant: e.target.value })}
                />
              </Field>
              <Decimal
                label={t('thickness') + ' (mm)'}
                value={data.thickness}
                min={0}
                max={500}
                change={(thickness) => patch({ thickness })}
              />
              <Field label={t('supplier')}>
                <input
                  maxLength={128}
                  value={data.supplier}
                  onChange={(e) => patch({ supplier: e.target.value })}
                />
              </Field>
            </div>
            <Field label={t('compatible')}>
              <select
                value={settings.profileId}
                onChange={(e) =>
                  patch({
                    settings: {
                      ...settings,
                      profileId: e.target.value,
                      profileRevision:
                        profiles.find((r) => r.id === e.target.value)?.revision ?? null,
                    },
                  })
                }
              >
                <option value="">{t('compatibleAll')}</option>
                {settings.profileId && !selected && (
                  <option value={settings.profileId} disabled>
                    {t('unknown')}
                  </option>
                )}
                {profiles.map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.name}
                  </option>
                ))}
              </select>
            </Field>
            <div className="form-grid">
              <Field label={t('protocol')}>
                <select
                  value={settings.protocol || ''}
                  onChange={(e) =>
                    patch({
                      settings: {
                        ...settings,
                        protocol: (e.target.value || null) as Profile['protocol'] | null,
                      },
                    })
                  }
                >
                  <option value="">{t('all')}</option>
                  {['simulator', 'grbl', 'grblhal', 'fluidnc'].map((v) => (
                    <option key={v} value={v}>
                      {v === 'simulator' ? t('simulation') : v}
                    </option>
                  ))}
                </select>
              </Field>
              <Field label={t('module')}>
                <input
                  maxLength={96}
                  value={settings.module}
                  onChange={(e) => patch({ settings: { ...settings, module: e.target.value } })}
                />
              </Field>
            </div>
            <Field label={t('description')}>
              <input
                maxLength={400}
                value={data.description}
                onChange={(e) => patch({ description: e.target.value })}
              />
            </Field>
            <Field label={t('source')}>
              <input
                maxLength={180}
                value={data.source}
                onChange={(e) => patch({ source: e.target.value })}
              />
            </Field>
            <Field label={t('status')}>
              <select
                value={data.status}
                onChange={(e) => patch({ status: e.target.value as Recipe['status'] })}
              >
                {['illustrative', 'untested', 'tested'].map((v) => (
                  <option key={v} value={v}>
                    {t(v)}
                  </option>
                ))}
              </select>
            </Field>
            <Field label={t('notes')} help={data.status === 'tested' ? t('testNotes') : undefined}>
              <textarea
                required={data.status === 'tested'}
                maxLength={1000}
                value={data.notes}
                onChange={(e) => patch({ notes: e.target.value })}
              />
            </Field>
          </div>
          <div className="stack">
            <h3>{t('processing')}</h3>
            {profiles.length > 0 && settings.profileId && !selected && (
              <Notice tone="error">{t('processMissing')}</Notice>
            )}
            {profile && (!profile.maxFeed || !profile.maxPower) && (
              <Notice>{t('stockMissing')}</Notice>
            )}
            {row?.data.status === 'tested' && data.status === 'untested' && (
              <Notice>{t('stockReset')}</Notice>
            )}
            <ProcessEditor
              settings={settings}
              update={(settings) => patch({ settings })}
              machine={profile ?? m.profile}
              machineId={profile ? settings.profileId : m.profileId}
              revision={selected?.revision}
            />
            <RecipeVisibility
              personal={!!data.personal}
              change={row ? undefined : (personal) => patch({ personal })}
            />
            <label className="check">
              <input
                type="checkbox"
                checked={data.favorite}
                onChange={(e) => patch({ favorite: e.target.checked })}
              />
              {t('favorite')}
            </label>
            <Notice>{t('materialHint')}</Notice>
          </div>
        </div>
        <div className="row end">
          <Button onClick={close}>{t('cancel')}</Button>
          <Button disabled={busy || stale} type="submit" variant="primary">
            {t('save')}
          </Button>
        </div>
      </form>
    </Modal>
  )
}
