import { useApp } from './context'
import type { Preview } from '../api/types'
import { useLang } from '../locales'
import { KeyValue, Notice, Panel } from './ui'

export function ExtensionAlerts() {
  const { status, online } = useApp()
  const { t, language } = useLang()
  if (!online || (!status.notices?.length && !status.degraded?.length)) return null
  return (
    <div>
      {status.degraded?.map((feature) => (
        <Notice key={feature}>{t('degraded.' + feature)}</Notice>
      ))}
      {status.notices?.map((row) => (
        <Notice tone={row.event.state === 'completed' ? 'ok' : 'info'} key={row.plugin}>
          {row.name[language]} · {t('pluginNotice')} · {row.event.id.slice(0, 8)} ·{' '}
          {t(row.event.state)}
        </Notice>
      ))}
    </div>
  )
}
export function Analysis({ report }: { report: Preview }) {
  const { status } = useApp()
  const { t, language, number, decimal } = useLang()
  const items = status.tools?.filter((tool) => tool.kind === 'analysis')
  if (!items?.length) return null
  return (
    <>
      {items.map((tool) => {
        const n = report[tool.metric as 'seconds' | 'total' | 'burn' | 'travel']
        return (
          <Notice tone={n >= tool.threshold ? 'warning' : 'info'} key={tool.id}>
            <b>{tool.name[language]}</b> · {t('metric.' + tool.metric)} · {number(n)} /{' '}
            {decimal(tool.threshold)} {n >= tool.threshold && t('pluginAnalysis')}
          </Notice>
        )
      })}
    </>
  )
}
export function HostExtensions() {
  const {
    status: { host, machine: m, tools },
    online,
  } = useApp()
  const { t, language, number, decimal } = useLang()
  const items = tools?.filter((tool) => tool.kind === 'dashboard')
  if (!items?.length) return null
  return (
    <Panel title={t('plugins')}>
      <KeyValue
        items={items.map((tool) => {
          const key = tool.metric
          const n = !online
            ? null
            : key === 'feed' || key === 'pwm'
              ? m[key]
              : host[key as 'cpu' | 'memory' | 'disk' | 'temperature']
          const suffix =
            key === 'temperature' ? ' °C' : key === 'feed' ? ' mm/min' : key === 'pwm' ? '' : ' %'
          return [
            tool.name[language] + ' · ' + t(key),
            <span className={n != null && n >= tool.threshold ? 'caution' : ''}>
              {number(n, suffix, 1)} · {t('pluginThreshold')} {decimal(tool.threshold)}
              {suffix}
            </span>,
          ]
        })}
      />
    </Panel>
  )
}
