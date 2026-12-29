import { plainNumber } from '../../utils/numbers'
import { useLang } from '../../locales'
import { settingIssues } from './settingConcerns'

export function SettingIssues({
  issues,
  settings,
}: {
  issues: unknown
  settings?: Record<string, number>
}) {
  const { t, language } = useLang()
  const items = settingIssues(issues)
  if (!items.length) return null
  const lines = items.map(({ reason, ids }) => (
    <li key={reason}>
      <code>
        {ids
          .map((id) => {
            const v = settings?.[id]
            return (
              '$' +
              id +
              (v != null && Number.isFinite(v) && reason !== 'missing'
                ? ' = ' + plainNumber(v, language)
                : '')
            )
          })
          .join(' · ')}
      </code>{' '}
      {t('usbSetting.' + reason)}
    </li>
  ))
  return (
    <div className="usb-setting-issues">
      <ul>{lines.slice(0, 3)}</ul>
      {lines.length > 3 && (
        <details>
          <summary>
            {lines.length === 4
              ? t('usbAdditionalIssue')
              : t('usbAdditionalIssues', { n: lines.length - 3 })}
          </summary>
          <ul>{lines.slice(3)}</ul>
        </details>
      )}
      {items.some(({ reason }) => reason.startsWith('profile') || reason === 'window') && (
        <div>{t('usbProfileConflict')}</div>
      )}
    </div>
  )
}
