import { Activity, FileText } from 'lucide-react'
import { Button, KeyValue, Field, Notice } from '../../components/ui'
import { useLang } from '../../locales'
import { stamp } from '../../utils/format'
import { SettingsComparison } from '../SettingsComparison'
import type { Observation, Reading } from './model'

function Sample({ reading: r }: { reading: Reading }) {
  const { t, language, number, bytes } = useLang()
  const os = { linux: 'Linux', macos: 'macOS', windows: 'Windows', other: '' }[r.system]
  const arch = r.architecture === 'other' ? '' : r.architecture
  return (
    <section className="hardware-reading">
      <h3>
        {t('hwSample.' + r.mode)} · {stamp(r.timestamp, language)}
      </h3>
      <p>{t('hwReadout', { count: r.samples, seconds: number(r.seconds) })}</p>
      <KeyValue
        items={[
          [t('hwCpu'), number(r.cpuMean, ' %') + ' / ' + number(r.cpuPeak, ' %')],
          [t('hwRss'), bytes(r.servicePeak)],
          [t('hwMemory'), number(r.memoryPeak, ' %') + ' / ' + bytes(r.ramTotal)],
          [
            t('hwTemp'),
            r.temperaturePeak == null ? t('hwUnknown') : number(r.temperaturePeak, ' °C'),
          ],
          [t('hwFree'), bytes(r.diskFree)],
          [t('hwSystem'), [os, r.kernel, arch].filter(Boolean).join(' · ') || t('hwUnknown')],
          [t('hwPi'), r.board || t('hwUnknown')],
          ['OpenLaserPi', r.version],
        ]}
      />
    </section>
  )
}

export function Measurements({
  entry,
  readOnly,
  text,
  edit,
  measure,
  save,
  busy,
  disabled,
}: {
  entry: Observation
  readOnly: boolean
  text: string
  edit: (value: string) => void
  measure: () => void
  save: () => void
  busy: string
  disabled: boolean
}) {
  const { t } = useLang()
  const { samples, firmware } = entry.data
  return (
    <div className="stack">
      <h3>{t('hwMeasureTitle')}</h3>
      {!readOnly && (
        <>
          <p>{t('hwSampleHint')}</p>
          <div className="row">
            <Button disabled={disabled || !!text} onClick={measure}>
              <Activity />
              {t('hwSample')}
            </Button>
            {busy === 'host' && <small role="status">{t('hwSampling')}</small>}
          </div>
        </>
      )}
      {Object.values(samples)
        .sort((a, b) => b.timestamp - a.timestamp)
        .map((sample) => (
          <Sample key={sample.mode} reading={sample} />
        ))}
      <h3>
        {t('hwFirmware')} · {entry.profile.protocol.toUpperCase()}
      </h3>
      {firmware && (
        <>
          <KeyValue items={[[t('version'), firmware.version || t('unknown')]]} />
          {Object.keys(firmware.settings).length > 0 ? (
            <SettingsComparison profile={entry.profile} settings={firmware.settings} />
          ) : (
            <p>{t('reportEmpty')}</p>
          )}
        </>
      )}
      {!readOnly && (
        <>
          <Notice tone="info">{t('hwTextHint')}</Notice>
          <Field label={t('reportSource')}>
            <textarea
              maxLength={32768}
              spellCheck={false}
              rows={4}
              autoComplete="off"
              autoCorrect="off"
              disabled={disabled}
              value={text}
              onChange={(e) => edit(e.target.value)}
            />
          </Field>
          <div className="row">
            <Button disabled={disabled || !text.trim()} onClick={save}>
              <FileText />
              {t('hwAddReport')}
            </Button>
          </div>
        </>
      )}
    </div>
  )
}
