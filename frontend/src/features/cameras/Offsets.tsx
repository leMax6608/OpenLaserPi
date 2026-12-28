import { Download } from 'lucide-react'
import { jsonFile } from '../../api/http'
import { Button, Notice } from '../../components/ui'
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
  const { t, number } = useLang()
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
            <tr key={i}>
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
