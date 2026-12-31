import { startPage, remember } from '../utils/preferences'
import { useState } from 'react'
import { PanelsTopLeft } from 'lucide-react'
import { api } from '../api/http'
import { useApp } from '../components/context'
import { Button, IconButton, Modal } from '../components/ui'
import { useLang } from '../locales'

export interface Layout {
  compactBed: boolean
  recent: boolean
  health: boolean
  camera: boolean
  tools: boolean
}

export function Customize({
  current,
  change,
}: {
  current: Layout
  change: (next: Layout) => void
}) {
  const { t } = useLang()
  const { action, canOperate } = useApp()
  const [landing, setLanding] = useState<string>(() => startPage(canOperate))
  const [draft, set] = useState<Layout>()
  const [busy, wait] = useState(false)
  const close = () => set(undefined)
  async function save() {
    if (!draft || busy) return
    wait(true)
    await action(async () => {
      change(await api('/me/dashboard', 'PUT', draft))
      remember('start-page', landing)
      close()
    }, t('saved'))
    wait(false)
  }
  return (
    <>
      <IconButton
        label={t('layoutTitle')}
        onClick={() => {
          setLanding(startPage(canOperate))
          set(current)
        }}
      >
        <PanelsTopLeft />
      </IconButton>
      {draft && (
        <Modal title={t('layoutTitle')} close={close}>
          <p>{t('layoutInfo')}</p>
          <fieldset className="stack" disabled={busy}>
            {(
              [
                ['compactBed', 'layoutCompactBed'],
                ['camera', 'layoutCamera'],
                ['recent', 'layoutRecent'],
                ['tools', 'layoutTools'],
                ['health', 'host'],
              ] as const
            ).map(([field, label]) => (
              <label className="check" key={field}>
                <input
                  type="checkbox"
                  checked={draft[field]}
                  onChange={(e) => set({ ...draft, [field]: e.target.checked })}
                />
                {t(label)}
              </label>
            ))}
            <label className="field">
              {t('layoutStartPage')}
              <select value={landing} onChange={(e) => setLanding(e.target.value)}>
                <option value="dashboard">{t('dashboard')}</option>
                <option value="machine">{t('machine')}</option>
                {canOperate && <option value="workspace">{t('workspace')}</option>}
              </select>
            </label>
            <small>{t('layoutStartHint')}</small>
          </fieldset>
          <div className="row end">
            <Button onClick={close}>{t('cancel')}</Button>
            <Button disabled={busy} variant="primary" onClick={() => void save()}>
              {t('save')}
            </Button>
          </div>
        </Modal>
      )}
    </>
  )
}
