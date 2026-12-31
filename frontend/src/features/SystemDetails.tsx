import { Download } from 'lucide-react'
import { jsonFile } from '../api/http'
import { Button, KeyValue, Modal, Notice } from '../components/ui'
import { useLang } from '../locales'
import { stamp } from '../utils/format'
import {
  archived,
  diagnosticSummary,
  lastBackup,
  type Diagnostics,
  type Copy,
  type Impact,
} from './systemSummary'

export function ArchiveStatus({ copy }: { copy: Copy }) {
  const { t, language } = useLang()
  const date = archived(copy)
  return (
    <>
      <strong>{date ? stamp(date, language) : t('sysDateUnknown')}</strong>
      {!date && <small>{t('sysImportedAt', { time: stamp(copy.created, language) })}</small>}
      <small>
        {copy.verifiedAt
          ? t('sysCheckedAt', { time: stamp(copy.verifiedAt, language) })
          : t('sysUnchecked')}
      </small>
      <small>
        {copy.restoredAt
          ? t('sysRestoredAt', { time: stamp(copy.restoredAt, language) })
          : t('sysUnrestored')}
      </small>
    </>
  )
}

export function DiagnosticPreview({ data, close }: { data: Diagnostics; close: () => void }) {
  const { t, language, bytes } = useLang()
  const { since, until, content, size, groups } = diagnosticSummary(data)
  return (
    <Modal title={t('sysPreviewData')} close={close} wide>
      <div className="stack">
        <KeyValue
          items={[
            [
              t('sysTimeSpan'),
              since != null && until != null
                ? stamp(since, language) + ' – ' + stamp(until, language)
                : t('sysNoEvents'),
            ],
            [
              t('sysEventCategories'),
              groups.map(([name, count]) => name + ' (' + count + ')').join(' · ') || '—',
            ],
            [t('sysScope'), t('sysEventSize', { count: data.events.length, size: bytes(size) })],
          ]}
        />
        <small>{t('sysPrivacy')}</small>
        <pre
          className="release-notes"
          dir="ltr"
          tabIndex={0}
          role="region"
          aria-label={t('sysDiagnosticContent')}
        >
          {content}
        </pre>
        <div className="row end">
          <Button onClick={close}>{t('cancel')}</Button>
          <Button variant="primary" onClick={() => jsonFile(data, 'OpenLaserPi-diagnostics')}>
            <Download />
            {t('sysExport')}
          </Button>
        </div>
      </div>
    </Modal>
  )
}

export function UpdateImpact({
  current,
  target,
  impact,
  copies,
}: {
  current?: string
  target: string
  impact?: Impact | null
  copies: Copy[]
}) {
  const { t, language } = useLang()
  const last = lastBackup(copies)
  const date = last && archived(last)
  const profiles = impact?.profiles
  return (
    <div className="stack small-gap update-impact">
      <strong>
        {t('sysImpact')} · {current ?? t('unknown')} → {target}
      </strong>
      <KeyValue
        items={[
          [t('sysMinimum'), impact?.minimum ?? t('unknown')],
          [
            t('sysLastCopy'),
            date ? stamp(date, language) : copies.length ? t('sysDateUnknown') : t('sysNoBackup'),
          ],
          [
            t('sysLastCheck'),
            last?.verifiedAt ? stamp(last.verifiedAt, language) : t('sysUnchecked'),
          ],
          [t('sysAffected'), profiles ? profiles.join(' · ') || t('sysNoProfiles') : t('unknown')],
          [t('sysSetupImpact'), impact?.usb ? t('sysUsb.' + impact.usb) : t('unknown')],
        ]}
      />
      {impact?.meetsMinimum === false && <Notice>{t('sysTooOld')}</Notice>}
      <small>{t('sysImpactSource')}</small>
    </div>
  )
}
