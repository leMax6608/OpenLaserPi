import { KeyValue } from './ui'
import { useApp } from './context'
import { useLang } from '../locales'

export function Position({
  compact = false,
  inches = false,
}: {
  compact?: boolean
  inches?: boolean
}) {
  const {
    status: { machine: m },
    online,
  } = useApp()
  const { t, number } = useLang()
  const axes = m.profile.axes.split('')
  const header = (name: string, short: string) => (
    <th scope="col" title={name}>
      <span className="coord-label">{name}</span>
      <span className="coord-short">{short}</span>
    </th>
  )
  return (
    <div className="coords">
      <table>
        <thead>
          <tr>
            <th scope="col">{t('axis')}</th>
            {header(t('workPosition'), t('workShort'))}
            {!compact &&
              header(
                t(m.simulation ? 'machinePosition' : 'usbBedPosition'),
                t(m.simulation ? 'machine' : 'placeBed'),
              )}
          </tr>
        </thead>
        <tbody>
          {axes.map((axis, i) => (
            <tr key={axis}>
              <th scope="row">{axis}</th>
              {[m.work, ...(compact ? [] : [m.position])].map((p, j) => (
                <td key={j}>
                  {online && p
                    ? number(
                        inches && axis !== 'A' ? p[i] / 25.4 : p[i],
                        '',
                        inches && axis !== 'A' ? 4 : 2,
                      )
                    : '—'}{' '}
                  <small>{axis === 'A' ? '°' : inches ? 'in' : 'mm'}</small>
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

export function Metrics() {
  const {
    status: { machine: m },
    online,
  } = useApp()
  const { t, number } = useLang()
  return (
    <KeyValue
      items={[
        online && m.angularFeed != null
          ? [t('angularSpeed'), number(m.angularFeed, ' °/min', 0)]
          : [t('feed'), online ? number(m.feed, ' mm/min', 0) : '—'],
        [
          <abbr title={t('powerHelp')}>{t('pwm')}</abbr>,
          online && m.pwm != null && m.profile.maxPower
            ? number((m.pwm / m.profile.maxPower) * 100, ' %')
            : '—',
        ],
        [t('air'), online && m.air != null ? t(m.air ? 'on' : 'off') : '—'],
      ]}
    />
  )
}
