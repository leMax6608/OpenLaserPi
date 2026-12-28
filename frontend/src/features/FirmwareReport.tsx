import { useState } from 'react'
import { FileText, TriangleAlert } from 'lucide-react'
import { ApiError, post } from '../api/http'
import { useApp } from '../components/context'
import { Button, KeyValue, Field, FileButton, Modal, Notice } from '../components/ui'
import { useLang } from '../locales'
import type { Entry, Profile } from '../api/types'

interface Report {
  protocol: 'grbl' | 'grblhal' | 'fluidnc' | 'marlin'
  version: string
  settings: Record<string, number>
  capabilities: Record<string, boolean>
}

export function FirmwareReport({ profiles }: { profiles: Entry<Profile>[] }) {
  const { t } = useLang()
  const [open, display] = useState(false)
  return (
    <>
      <Button onClick={() => display(true)}>
        <FileText />
        {t('reportTitle')}
      </Button>
      {open && <Review profiles={profiles} close={() => display(false)} />}
    </>
  )
}

function Review({ profiles, close }: { profiles: Entry<Profile>[]; close: () => void }) {
  const { t } = useLang()
  const {
    action,
    status: { machine: m },
  } = useApp()
  const [source, edit] = useState('')
  const [data, show] = useState<Report>()
  const [busy, working] = useState(false)
  const options = profiles.filter((r) => r.data.protocol === 'grbl')
  const [selection, choose] = useState(m.profileId)
  const profile = options.find((r) => r.id === selection) ?? options[0]
  const expected: Record<string, number | null> = {
    '30': profile?.data.maxPower,
    '130': profile?.data.width,
    '131': profile?.data.height,
    '110': profile?.data.maxFeed,
    '111': profile?.data.maxFeed,
  }
  const load = (work: () => Promise<void>) => {
    working(true)
    show(undefined)
    void action(work).finally(() => working(false))
  }
  return (
    <Modal title={t('reportTitle')} close={close} wide>
      <div className="stack">
        <p>{t('reportHelp')}</p>
        <Field label={t('reportSource')}>
          <textarea
            autoComplete="off"
            autoCorrect="off"
            spellCheck={false}
            rows={5}
            value={source}
            disabled={busy}
            maxLength={32768}
            onChange={(e) => {
              edit(e.target.value)
              show(undefined)
            }}
          />
        </Field>
        <div className="row">
          <FileButton
            label={t('reportFile')}
            accept=".txt"
            disabled={busy}
            choose={(files) =>
              load(async () => {
                if (files[0].size > 32768) throw new ApiError('tooLarge')
                edit(await files[0].text())
              })
            }
          />
          <Button
            variant="primary"
            disabled={busy || !source.trim()}
            onClick={() =>
              load(async () => {
                show(await post<Report>('/machine/reports', { text: source }))
              })
            }
          >
            {t('reportRun')}
          </Button>
        </div>
        {data && (
          <section className="stack" aria-label={t('setupReported')}>
            <KeyValue
              items={[
                [t('protocol'), data.protocol.toUpperCase()],
                [t('version'), data.version || t('unknown')],
              ]}
            />
            {data.protocol === 'marlin' ? (
              <>
                <Notice>{t('reportMarlin')}</Notice>
                <KeyValue
                  items={Object.entries(data.capabilities).map(([k, v]) => [
                    t('reportFlag.' + k),
                    t(v ? 'on' : 'off'),
                  ])}
                />
              </>
            ) : Object.keys(data.settings).length > 0 ? (
              <>
                <Field label={t('reportCompared')}>
                  <select value={profile?.id} onChange={(e) => choose(e.target.value)}>
                    {options.map((r) => (
                      <option key={r.id} value={r.id}>
                        {r.name}
                      </option>
                    ))}
                  </select>
                </Field>
                <div className="coords report-table">
                  <table>
                    <thead>
                      <tr>
                        <th>{t('reportField')}</th>
                        <th>{t('reportObserved')}</th>
                        <th>{t('profile')}</th>
                      </tr>
                    </thead>
                    <tbody>
                      {Object.entries(data.settings).map(([k, v]) => {
                        const check =
                          expected[k] != null &&
                          (['110', '111'].includes(k) ? expected[k] > v : v !== expected[k])
                        return (
                          <tr key={k}>
                            <th scope="row">{'$' + k + ' · ' + t('setting.' + k)}</th>
                            <td>{v}</td>
                            <td>
                              {expected[k] ?? '—'}
                              {check && (
                                <small className="discrepancy">
                                  <TriangleAlert />
                                  {t('reportMismatch')}
                                </small>
                              )}
                            </td>
                          </tr>
                        )
                      })}
                    </tbody>
                  </table>
                </div>
                {!(
                  data.settings['31'] === 0 &&
                  data.settings['30'] > 0 &&
                  data.settings['32'] === 1
                ) && <Notice>{t('reportPower')}</Notice>}
              </>
            ) : (
              <p>{t('reportEmpty')}</p>
            )}
          </section>
        )}
        <Notice>{t('reportBoundary')}</Notice>
      </div>
    </Modal>
  )
}
