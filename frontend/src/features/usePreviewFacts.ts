import type { JobSummary, Preview, Profile } from '../api/types'
import { useLang } from '../locales'
import { workpieceBounds } from './preparation'
import { duration } from '../utils/format'

export function usePreviewFacts(report: Preview | JobSummary, profile?: Profile) {
  const { number } = useLang()
  const b = 'ceiling' in report ? report.frameBounds : workpieceBounds(report)
  const ceiling = 'ceiling' in report ? report.ceiling : profile?.maxPower
  const size = number(b[2] - b[0]) + ' × ' + number(b[3] - b[1]) + ' mm'
  const percent = ceiling ? (100 * report.maxPower) / ceiling : null
  // A non-zero target must not look like the laser-off state after rounding.
  const power =
    percent != null && percent > 0 && percent < 0.1
      ? '< ' + number(0.1, ' %')
      : number(percent, ' %')
  return { size, power, time: duration(report.seconds) }
}
