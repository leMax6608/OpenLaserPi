import { useLang } from '../../locales'
import type { estimateOffcuts } from './offcuts'

export function OffcutSummary({
  data,
  unit,
}: {
  data: ReturnType<typeof estimateOffcuts>
  unit: 'mm' | 'in'
}) {
  const { t, number } = useLang()
  const scale = unit === 'in' ? 25.4 : 1
  const area = (mm: number) => number(mm / (scale * scale), ' ' + unit + '²', 2)
  const size = (n: number) => number(Math.floor((n / scale) * 1000) / 1000, '', 3)
  return (
    <div className="offcut-summary">
      <strong>{t('offcutHeading')}</strong>
      <span>
        {t('offcutUsed', {
          used: area(data.used),
          total: area(data.total),
          percent: number((100 * data.used) / data.total, ' %', 1),
        })}
      </span>
      {data.pieces.length > 0 && (
        <ol>
          {data.pieces.map((b, i) => (
            <li key={i}>
              {size(b.maxX - b.minX)} × {size(b.maxY - b.minY)} {unit} · X {size(b.minX)} · Y{' '}
              {size(b.minY)}
            </li>
          ))}
        </ol>
      )}
      <small>{t('offcutCaveat')}</small>
    </div>
  )
}
