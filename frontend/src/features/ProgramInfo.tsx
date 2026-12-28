import { Download } from 'lucide-react'
import { jsonFile } from '../api/http'
import type { Bounds, Preview, Profile, ExportReview } from '../api/types'
import { useLang } from '../locales'
import { Button, KeyValue, Notice } from '../components/ui'
import { exportReport, headerDifference } from './exchange'

export function useProgramFormat() {
  const { decimal, number } = useLang()
  const compact = (n: number) => decimal(+n.toFixed(5))
  const box = (b: Bounds) =>
    'X ' + compact(b[0]) + ' … ' + compact(b[2]) + ' · Y ' + compact(b[1]) + ' … ' + compact(b[3])
  const xy = (point: number[]) => 'X ' + compact(point[0]) + ' · Y ' + compact(point[1]) + ' mm'
  const pose = (point: number[], axes: Profile['axes']) =>
    xy(point) +
    (axes === 'XY'
      ? ''
      : ' · ' + axes[2] + ' ' + compact(point[2]) + (axes === 'XYA' ? '°' : ' mm'))
  const range = (values: [number, number] | null, fmt: (v: number) => string = compact) =>
    !values
      ? '—'
      : values[0] === values[1]
        ? fmt(values[0])
        : fmt(values[0]) + ' – ' + fmt(values[1])
  const percent = (n: number, max: number | null) => (max ? number((n * 100) / max, '', 2) : '—')
  return { box, pose, range, percent }
}

export function ProgramInfo({
  report,
  profile,
  hash,
  children,
}: {
  report: Preview
  profile: Profile
  hash: string
  children?: React.ReactNode
}) {
  const { t } = useLang()
  const { box, pose, range } = useProgramFormat()
  const p = report.program
  if (!p) return null
  const h = p.header
  return (
    <details className="export-info" open={!!h}>
      <summary>
        {h ? t('programCheck') + ' · ' + h.name + ' ' + h.version : t('programDetails')}
      </summary>
      <div className="stack">
        {h && (
          <>
            <small>{t('programUntrusted')}</small>
            <KeyValue
              items={[
                [t('programOrigin'), t('exportOrigin.' + h.origin)],
                [t('programClaim'), h.bounds ? box(h.bounds) : '—'],
              ]}
            />
            {headerDifference(report) && <Notice>{t('programHeaderDifferent')}</Notice>}
          </>
        )}
        <KeyValue
          items={[
            [
              t('programMeasured'),
              report.markBounds ? box(report.markBounds) + ' mm' : t('programTravelOnly'),
            ],
            [t('programStart'), pose(report.position, profile.axes)],
            [t('programShift'), pose(report.offset, profile.axes)],
            [
              t('programCoords'),
              t('programDistance.' + p.distance) + ' · ' + t('programUnits.' + p.units),
            ],
            [t('programMode'), p.modes.map((n) => 'M' + n).join(' / ') || '—'],
            [t('programFeed'), p.markFeed ? range(p.markFeed) + ' mm/min' : '—'],
            [t('programPower'), range(p.markS, (n) => 'S' + n)],
            [t('programAir'), t(p.air ? 'yes' : 'no')],
            [t('programCurrentProfile'), 'S0 – S' + profile.maxPower],
          ]}
        />
        {p.startDependent && <Notice>{t('programDepends')}</Notice>}
        <div>
          <Button
            onClick={() =>
              jsonFile(exportReport(report, profile, hash), 'openlaserpi-program-report')
            }
          >
            <Download />
            {t('programReport')}
          </Button>
        </div>
        {children}
      </div>
    </details>
  )
}
export function PinnedReview({ review, profile }: { review: ExportReview; profile: Profile }) {
  const { t } = useLang()
  const { pose } = useProgramFormat()
  const p = review.placement
  return (
    <div className="stack small-gap">
      <b>{t(p ? 'programLocked' : 'programLimits')}</b>
      {review.sValueMax && (
        <small>
          {t('programMax')} · S{review.sValueMax}
        </small>
      )}
      {p && (
        <>
          <small>
            {t('programStart')} · {pose(p.position, profile.axes)}
          </small>
          <small>
            {t('programShift')} · {pose(p.offset, profile.axes)}
          </small>
          <small>{t('programPinHelp')}</small>
        </>
      )}
    </div>
  )
}
