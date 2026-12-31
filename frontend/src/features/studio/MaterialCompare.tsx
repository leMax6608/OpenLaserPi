import type { Entry } from '../../api/types'
import { Modal } from '../../components/ui'
import { useLang } from '../../locales'
import { convertSpeed, stockNumber, stockLabel } from './materials'
import { operationName, recipeLabel, type Recipe } from './model'

export function MaterialCompare({ pair, close }: { pair: Entry<Recipe>[]; close: () => void }) {
  const { t, language } = useLang()
  const values = pair.map(({ data }) => {
    const p = data.settings
    const feed = p.unit === 'mm/s' ? convertSpeed(p.speed, 'mm/min') : p.speed
    return {
      material: stockLabel(data, language),
      process: t(operationName(p.operation)),
      speed: stockNumber(feed, language) + ' mm/min',
      power: stockNumber(p.power, language) + ' %',
      passes: p.passes + '×',
      air: t(p.air ? 'on' : 'off'),
      interval:
        p.operation === 'raster' || p.operation === 'fill'
          ? stockNumber(p.interval, language) + ' mm'
          : '—',
      status: t(data.status),
    }
  })
  const [a, b] = values
  return (
    <Modal title={t('comparePresets')} close={close} wide>
      <small>{t('compareHelp')}</small>
      <table className="preset-comparison">
        <thead>
          <tr>
            <th scope="col">{t('compareProperty')}</th>
            {pair.map((row) => (
              <th key={row.id} scope="col">
                {recipeLabel(row.data, t)} <small>V{row.revision}</small>
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {(Object.keys(a) as Array<keyof typeof a>).map((name) => (
            <tr key={name} className={a[name] !== b[name] ? 'values-differ' : ''}>
              <th scope="row">
                {t(name)}
                {a[name] !== b[name] && <span aria-label={t('compareDifferent')}> ≠</span>}
              </th>
              <td>{a[name]}</td>
              <td>{b[name]}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </Modal>
  )
}
