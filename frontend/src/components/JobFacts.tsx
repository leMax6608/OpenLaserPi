import type { JobSummary, Preview, Profile } from '../api/types'
import { useLang } from '../locales'
import { usePreviewFacts } from '../features/usePreviewFacts'
export function JobFacts({
  report,
  profile,
}: { report: Preview; profile: Profile } | { report: JobSummary; profile?: never }) {
  const { t } = useLang()
  const { size, power, time } = usePreviewFacts(report, profile)
  return (
    <dl className="job-facts">
      <div>
        <dt>{t('bounds')}</dt>
        <dd>{size}</dd>
      </div>
      <div>
        <dt>{t('jobPeakPwm')}</dt>
        <dd>{power}</dd>
      </div>
      {report.seconds !== null && (
        <div>
          <dt>{t('jobTimeShort')}</dt>
          <dd>{time}</dd>
        </div>
      )}
    </dl>
  )
}
