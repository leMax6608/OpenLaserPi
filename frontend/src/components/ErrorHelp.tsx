import { useState } from 'react'
import { ApiError } from '../api/http'
import { useLang } from '../locales'

export type Guide =
  | 'guideOrigins'
  | 'guideUsb'
  | 'guideCamera'
  | 'guideMqtt'
  | 'guideRecover'
  | 'guideMaterials'
  | 'guideCompiled'
  | 'guidePause'

export function errorGuide(error: unknown): Guide | undefined {
  const code = error instanceof ApiError ? error.code : typeof error === 'string' ? error : ''
  if (
    /^(usb|physical|commission|serial|legacyPanel|firmware|reportIncomplete|badFrame|controller)/.test(
      code,
    )
  )
    return 'guideUsb'
  if (/^(camera|calibration)/.test(code)) return 'guideCamera'
  if (/^broker/.test(code)) return 'guideMqtt'
  if (/^(backup|restore|storage|checkpoint)/.test(code)) return 'guideRecover'
  if (/^(format|compiled|syntax|export|unsupported)/.test(code)) return 'guideCompiled'
  if (/^(material|testCapture|testResult)/.test(code)) return 'guideMaterials'
  if (/^(alarm|fault|restart|interrupted|timeout)/.test(code)) return 'guidePause'
  if (
    /^(preflight|bounds|profile|position|feed|power|reference|outside|travel|changedState|expired|sheet|origin|axis|program|projectReview|motionOnly)/.test(
      code,
    )
  )
    return 'guideOrigins'
}

export function ErrorHelp({
  error,
  fallback,
  onToggle,
}: {
  error?: unknown
  fallback?: Guide
  onToggle?: (open: boolean) => void
}) {
  const { t } = useLang()
  const topic = errorGuide(error) ?? fallback
  const [shown, open] = useState(false)
  if (!topic) return null
  return (
    <span className="error-guide">
      <button
        className="link"
        type="button"
        aria-expanded={shown}
        onClick={() => {
          open(!shown)
          onToggle?.(!shown)
        }}
      >
        {t(shown ? 'inlineBack' : 'inlineHelp')}
      </button>
      {shown && (
        <span className="error-guide-text">
          <strong>{t(topic)}</strong>
          {t(topic + 'Text')}
        </span>
      )}
    </span>
  )
}
