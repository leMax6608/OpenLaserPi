import { useState } from 'react'
import { PanelsTopLeft } from 'lucide-react'
import { api } from '../api/http'
import { useApp } from '../components/context'
import { Button, IconButton, Modal } from '../components/ui'
import { useLang } from '../locales'

export interface Layout {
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
  const { action } = useApp()
  const [draft, set] = useState<Layout>()
  const [busy, wait] = useState(false)
  const close = () => set(undefined)
  async function save() {
    if (!draft || busy) return
    wait(true)
    await action(async () => {
      change(await api('/me/dashboard', 'PUT', draft))
      close()
    }, t('saved'))
    wait(false)
  }
  return (
    <>
      <IconButton label={t('layoutTitle')} onClick={() => set(current)}>
        <PanelsTopLeft />
      </IconButton>
      {draft && (
        <Modal title={t('layoutTitle')} close={close}>
          <p>{t('layoutInfo')}</p>
          <fieldset className="stack" disabled={busy}>
            {(
              [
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
