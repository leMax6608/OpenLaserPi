import { TriangleAlert } from 'lucide-react'
import type { Profile } from '../api/types'
import { Notice } from '../components/ui'
import { useLang } from '../locales'

export function SettingsComparison({
  profile,
  settings,
}: {
  profile?: Profile
  settings: Record<string, number>
}) {
  const { t } = useLang()
  const expected: Record<string, number | null | undefined> = {
    '30': profile?.maxPower,
    '130': profile?.width,
    '131': profile?.height,
    '110': profile?.maxFeed,
    '111': profile?.maxFeed,
  }
  return (
    <>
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
            {Object.entries(settings).map(([k, v]) => {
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
      {!(settings['31'] === 0 && settings['30'] > 0 && settings['32'] === 1) && (
        <Notice>{t('reportPower')}</Notice>
      )}
    </>
  )
}
