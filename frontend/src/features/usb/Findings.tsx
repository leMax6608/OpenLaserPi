import { ErrorHelp } from '../../components/ErrorHelp'
import { useLang } from '../../locales'
import { KeyValue, Notice } from '../../components/ui'
import { ControllerFindings } from './ControllerFindings'
import { SettingIssues } from './SettingIssues'
import type { Survey } from './survey'
import './survey.css'

export function Findings({ report: r }: { report: Survey }) {
  const { t, number, decimal } = useLang()
  const s = r.settings
  const pair = (a: number, b: number, separator = ' × ') =>
    [a, b].map((n) => (Number.isFinite(s[n]) ? decimal(s[n]) : '—')).join(separator)
  return (
    <>
      <div className="survey-values">
        <KeyValue
          items={[
            [t('firmware'), r.firmware],
            [t('surveyTravel'), pair(130, 131) + ' mm'],
            [t('surveyHoming'), t(s[22] == null ? 'unknown' : s[22] ? 'on' : 'off')],
            [t('surveyScale'), pair(31, 30, ' … ')],
          ]}
        />
      </div>
      <details>
        <summary>{t('usbSettingsLabel')}</summary>
        <KeyValue
          items={[
            ...(r.named['Laser/FullPower'] !== undefined
              ? [[t('surveyFullPower'), r.named['Laser/FullPower']] as [string, string]]
              : []),
            [t('surveyRates'), pair(110, 111, ' / ') + ' mm/min'],
            ...(r.home
              ? [
                  [t('surveyHome'), r.home.map((n) => number(n, '', 3)).join(' · ') + ' mm'] as [
                    string,
                    string,
                  ],
                ]
              : []),
          ]}
        />
        <pre>
          {Object.entries({ ...s, ...r.named })
            .map(([k, v]) => '$' + k + '=' + v)
            .join('\n')}
        </pre>
      </details>
      <ControllerFindings report={r} />
      {r.issue ? (
        <Notice tone="error" alert>
          {t(
            r.settingIssues && (r.issue === 'usbSettings' || r.issue === 'reportIncomplete')
              ? 'usbReviewSettings'
              : 'error.' + r.issue,
          )}
          <ErrorHelp fallback="guideUsb" />
          <SettingIssues issues={r.settingIssues} settings={s} />
        </Notice>
      ) : !s[22] ? (
        <Notice>{t('surveyNoHome')}</Notice>
      ) : null}
    </>
  )
}
