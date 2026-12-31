import { Download } from 'lucide-react'
import { jsonFile } from '../../api/http'
import { Button, Notice } from '../../components/ui'
import { stamp } from '../../utils/format'
import { useLang } from '../../locales'
import type { Report } from './alignment'

export default function Offsets({
  result,
  back,
  close,
}: {
  result: Report
  back: () => void
  close: () => void
}) {
  const { t, number, language } = useLang()
  const [w, h] = result.bed
  const factor = Math.min(300 / w, 182 / h)
  const width = w * factor,
    height = h * factor
  const worst =
    result.maximum > 0 ? result.marks.findIndex((mark) => mark.distance === result.maximum) : -1
  const mm = (n: number) => number(n, ' mm', 3)
  return (
    <div className="stack">
      <h3 role="status">
        {t('cameraResult')}
        {result.chart ? ' · ' + t('cameraChart') : ''}
      </h3>
      <div className="check-result">
        <div>
          <small>{t('cameraOffsetMax')}</small>
          <b>{mm(result.maximum)}</b>
        </div>
        <div>
          <small>{t('cameraOffsetRms')}</small>
          <b>{mm(result.rms)}</b>
        </div>
      </div>
      <div className="offsets-map">
        <svg
          viewBox={[-14, -14, width + 28, height + 28].join(' ')}
          role="img"
          aria-label={t('chartGeometry')}
        >
          <rect
            x={0}
            y={0}
            width={width}
            height={height}
            fill="var(--panel)"
            stroke="var(--border)"
          />
          {result.marks.map(({ reference: [x, y], observed: [ox, oy] }, i) => {
            const a = x * factor,
              b = (h - y) * factor,
              c = ox * factor,
              d = (h - oy) * factor
            return (
              <g key={i} style={{ color: i === worst ? 'var(--red)' : 'var(--accent-strong)' }}>
                <line x1={a} y1={b} x2={c} y2={d} stroke="currentColor" strokeWidth="1.5" />
                <circle cx={a} cy={b} r="5.5" stroke="currentColor" strokeWidth="1.5" fill="none" />
                <circle cx={c} cy={d} r="2.7" fill="currentColor" />
                {i === worst && (
                  <circle cx={a} cy={b} r="9" stroke="currentColor" strokeWidth="1.4" fill="none" />
                )}
                <text
                  x={a + (a > width * 0.85 ? -17 : 11)}
                  y={b + (b < 15 ? 12 : -5)}
                  fontSize="12"
                  fontWeight="650"
                  fill="var(--text)"
                >
                  {i + 1}
                </text>
              </g>
            )
          })}
        </svg>
        <div className="stack small-gap">
          <b>{worst >= 0 ? t('chartWorst', { point: worst + 1 }) : t('chartExact')}</b>
          <small>{t('chartKey')}</small>
          <small>{t('chartMeasured', { time: stamp(result.checkedAt, language) })}</small>
          <small>
            {t('chartDevice')} · {result.cameraId.slice(0, 8)} · V{result.cameraRevision}
          </small>
          <small>
            {t('profile')} · {result.profile} · V{result.profileRevision}
          </small>
        </div>
      </div>
      <table className="check-table">
        <thead>
          <tr>
            <th scope="col">#</th>
            <th scope="col">ΔX (mm)</th>
            <th scope="col">ΔY (mm)</th>
            <th scope="col">{t('cameraDistance')} (mm)</th>
          </tr>
        </thead>
        <tbody>
          {result.marks.map((p, i) => (
            <tr key={i} className={i === worst ? 'offset-max' : undefined}>
              <th scope="row">{i + 1}</th>
              <td>{number(p.dx, '', 3)}</td>
              <td>{number(p.dy, '', 3)}</td>
              <td>{number(p.distance, '', 3)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <small>
        {t('cameraSampling')} · {result.mmPerPixel.map((v) => number(v, '', 3)).join(' × ')} mm/px ·{' '}
        {result.pixels.join(' × ')} px
      </small>
      <Notice tone="info">{t('cameraAdvisory')}</Notice>
      <div className="row end wrap">
        <Button onClick={back}>{t('cameraRecheck')}</Button>
        <Button onClick={() => jsonFile(result, 'openlaserpi-camera-alignment')}>
          <Download />
          {t('cameraDownload')}
        </Button>
        <Button variant="primary" onClick={close}>
          {t('close')}
        </Button>
      </div>
    </div>
  )
}
