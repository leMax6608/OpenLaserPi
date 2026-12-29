import type { UsbIncident } from '../../api/types'
import { KeyValue } from '../../components/ui'
import { useLang } from '../../locales'
import { stamp } from '../../utils/format'
import { replyCode, replyMeaning } from './diagnostic'

export function ControllerIncident({ info }: { info: UsbIncident }) {
  const { t, language } = useLang()
  const code = replyCode(info)
  return (
    <section aria-label={t('incidentTitle')} className="controller-incident">
      <h3>{t('incidentTitle')}</h3>
      {code && (
        <p>
          <code>{code}</code> {replyMeaning(info, t)}
        </p>
      )}
      <KeyValue
        items={[
          [t('incidentTime'), stamp(info.at, language)],
          [t('incidentStage'), t('incidentStage.' + info.phase)],
          ...(info.line != null
            ? ([
                [t('incidentLine'), t('line', { line: info.line })],
                [t('incidentCounters'), [info.sent, info.accepted, info.executed].join(' · ')],
              ] as [string, string][])
            : []),
        ]}
      />
      {info.line != null && <small>{t('incidentLineHint')}</small>}
    </section>
  )
}
