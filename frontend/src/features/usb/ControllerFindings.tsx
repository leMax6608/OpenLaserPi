import { Download } from 'lucide-react'
import { jsonFile } from '../../api/http'
import { Button, Notice } from '../../components/ui'
import { useLang } from '../../locales'
import { controllerCheck, powerReport, sections } from './controllerCheck'
import { radioStatus } from './survey'
import './connection.css'

function unit(key: string) {
  if (key === 'Spindle/PWM/Frequency') return ' Hz'
  return ['Spindle/PWM/Max', 'Spindle/PWM/Min', 'Spindle/PWM/Off'].includes(key) ? ' %' : ''
}

export function ControllerFindings({
  report,
  failed = false,
}: {
  report: unknown
  failed?: boolean
}) {
  const { t } = useLang()
  const check = controllerCheck(report)
  if (!check)
    return failed ? (
      <Notice alert tone="error">
        {t('error.espReport')}
      </Notice>
    ) : null
  const { named, settings, controlIssues, powerTargets } = check
  const radio = named['Radio/Mode']
  const live = radioStatus(named)
  const conflicts = sections.filter((code) => controlIssues?.[code]?.length)
  const blocked =
    (live && live !== 'surveyRadioOff') || radio === 'STA' || radio === 'AP' || conflicts.length > 0
  const save = (
    <Button onClick={() => jsonFile(powerReport(check), 'openlaserpi-controller')}>
      <Download /> {t('controllerDownload')}
    </Button>
  )
  if (!blocked && !failed)
    return (
      <>
        {live && <small>{t(live)}</small>}
        {radio === 'NONE' && <small>{t('controllerNoRadio')}</small>}
        {named['Spindle/PWM/Frequency'] && (
          <small>
            {t('controllerFrequency')} · {Number(named['Spindle/PWM/Frequency'])} Hz
          </small>
        )}
        <details>
          <summary>{t('controllerExport')}</summary>
          <p>{t('controllerExportHint')}</p>
          {save}
        </details>
      </>
    )
  return (
    <div className="controller-findings">
      <Notice alert={failed}>
        <strong>{t('surveyReadOnly')}</strong>
        {live ? (
          <div>{t(live)}</div>
        ) : (
          (radio === 'STA' || radio === 'AP') && (
            <div>
              {t('surveyRadioMode', {
                mode: t(radio === 'STA' ? 'radioStation' : 'radioAccessPoint'),
              })}
            </div>
          )
        )}
        {conflicts.map((code) => (
          <div key={code} className="controller-mismatch">
            <div>{t(code === 'espScale' ? 'surveyScaleMismatch' : 'error.' + code)}</div>
            {controlIssues?.[code]?.map((name) => (
              <div key={name}>
                <code>
                  {name} = {named[name] || '—'}
                  {named[name] && unit(name)}
                </code>
                {powerTargets?.[name] != null && (
                  <div>
                    {t('surveyDriverValue', { value: String(powerTargets[name]) + unit(name) })}
                  </div>
                )}
              </div>
            ))}
            {code === 'espFullPower' && <code>$30 = {settings[30] ?? '—'}</code>}
          </div>
        ))}
      </Notice>
      <small>{t('controllerExportHint')}</small>
      {save}
    </div>
  )
}
