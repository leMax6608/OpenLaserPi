import { Check, Cpu, Usb, Upload } from 'lucide-react'
import { useState } from 'react'
import { ApiError, loadJson } from '../../api/http'
import type { Profile, Setup } from '../../api/types'
import { Button, FileButton, Notice, Field } from '../../components/ui'
import { describe, useLang } from '../../locales'
import { newLaser, namedLaser } from '../newLaser'
import { useLabelChoice } from './LabelChoice'
import { ProfileIdentity } from './ProfileIdentity'
import { profileIdentity } from './profileDraft'

export interface SetupChoice {
  profile: string
  custom: Profile | null
}

export function SetupEquipment({
  setup,
  choice,
  change,
  validate,
  busy,
  loading,
  expanded,
}: {
  setup: Setup
  choice: SetupChoice
  change: (choice: SetupChoice) => void
  validate: boolean
  expanded: boolean
  busy: boolean
  loading: (value: boolean) => void
}) {
  const { t, number } = useLang()
  const [issue, failed] = useState<unknown>()
  const { custom, profile } = choice
  const simulated = setup.profiles?.filter((v) => v.data.protocol === 'simulator') ?? []
  const active = custom ? namedLaser(custom) : simulated.find((v) => v.id === profile)?.data
  const sim = !custom || custom.protocol === 'simulator'
  const [laser, keep] = useState<Profile>(!sim && custom ? custom : newLaser)
  const [reading, load] = useState(false)
  const select = (value: SetupChoice) => {
    failed(undefined)
    if (value.custom && value.custom.protocol !== 'simulator') keep(value.custom)
    change(value)
  }

  const plate = useLabelChoice({
    data: custom ?? laser,
    enabled: !sim,
    hints: setup.labelHints ?? [],
    update: (next) => select({ profile, custom: next }),
  })

  async function pick(file: File) {
    load(true)
    loading(true)
    failed(undefined)
    try {
      const candidate = await loadJson<Profile>(file)
      if (
        !candidate ||
        candidate.version !== 1 ||
        typeof candidate.name !== 'string' ||
        typeof candidate.manufacturer !== 'string' ||
        typeof candidate.model !== 'string' ||
        (candidate.origin != null &&
          !['bottom-left', 'bottom-right', 'top-left', 'top-right', 'unknown'].includes(
            candidate.origin,
          )) ||
        !['simulator', 'grbl', 'grblhal', 'fluidnc'].includes(candidate.protocol) ||
        [candidate.width, candidate.height].some(
          (value) => value != null && (typeof value !== 'number' || !(value > 0 && value <= 5000)),
        ) ||
        Object.keys(profileIdentity(namedLaser(candidate), t).errors).length
      )
        throw new ApiError('invalid')
      plate.clearLabel()
      select({ profile: 'simulator', custom: candidate })
    } catch (e) {
      failed(e)
    } finally {
      load(false)
      loading(false)
    }
  }

  return (
    <fieldset className="setup-machine" disabled={busy || reading}>
      <div className="choices" role="group" aria-label={t('mode')}>
        {(
          [
            ['simulation', Cpu],
            ['diagnostics', Usb],
          ] as const
        ).map(([v, Icon]) => {
          const chosen = sim === (v === 'simulation')
          return (
            <button
              type="button"
              className="choice"
              key={v}
              aria-pressed={chosen}
              onClick={() => {
                if (!chosen) select({ profile: 'simulator', custom: sim ? laser : null })
              }}
            >
              <Icon />
              <span>{t(v === 'simulation' ? 'simulation' : 'ownLaser')}</span>
              {chosen && <Check />}
            </button>
          )
        })}
      </div>
      {sim ? (
        <div className="setup-profile">
          {(expanded || custom || simulated.length > 1) && (
            <>
              {simulated.length > 1 || custom ? (
                <Field label={t('profile')}>
                  <select
                    value={custom ? 'custom' : profile}
                    onChange={(e) => select({ profile: e.target.value, custom: null })}
                  >
                    {custom && <option value="custom">{custom.name}</option>}
                    {simulated.map((v) => (
                      <option key={v.id} value={v.id}>
                        {v.name}
                      </option>
                    ))}
                  </select>
                </Field>
              ) : (
                <b>{active?.name}</b>
              )}
              {active?.width && active.height ? (
                <small>
                  {number(active.width)} × {number(active.height)} mm · {t('originLabel')}{' '}
                  {t(active.origin ?? 'unknown')}
                </small>
              ) : null}
            </>
          )}
        </div>
      ) : (
        custom && (
          <>
            <p>{t('setupUSB')}</p>
            <ProfileIdentity
              data={custom}
              update={plate.changeIdentity}
              suggest
              errors={validate ? profileIdentity(namedLaser(custom), t).errors : {}}
            />
            {plate.choice}
            {active?.name && (
              <div className="setup-profile">
                <b>{active.name}</b>
                <small>
                  {active.protocol.toUpperCase()} ·{' '}
                  {active.width && active.height
                    ? number(active.width) + ' × ' + number(active.height) + ' mm'
                    : t('setupAreaRead')}{' '}
                  · {t('originLabel')} {t(active.origin ?? 'unknown')}
                </small>
              </div>
            )}
            {!setup.diagnostics && <Notice>{t('diagnosticOff')}</Notice>}
          </>
        )
      )}
      {(!sim || expanded || custom) && (
        <div className="row">
          <FileButton
            label={
              <>
                <Upload />
                {t(reading ? 'loading' : 'importProfile')}
              </>
            }
            accept=".json"
            choose={(files) => void pick(files[0])}
          />
          {custom && sim && (
            <Button onClick={() => select({ profile: 'simulator', custom: null })}>
              {t('setupDefaultBed')}
            </Button>
          )}
        </div>
      )}
      {!!issue && (
        <Notice alert tone="error">
          {describe(issue, t)}
        </Notice>
      )}
    </fieldset>
  )
}
