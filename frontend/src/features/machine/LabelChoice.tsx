import { useEffect, useState } from 'react'
import { Check, Undo2 } from 'lucide-react'
import type { Profile, LabelHint } from '../../api/types'
import { api } from '../../api/http'
import { useLang } from '../../locales'
import { Button } from '../../components/ui'
import { applyLabel, nameplateFor } from './nameplate'

export function useLabelChoice({
  data,
  hints,
  update,
  enabled,
}: {
  enabled: boolean
  data: Profile
  hints?: LabelHint[]
  update: (v: Profile) => void
}) {
  const { t, decimal } = useLang()
  const [labels, setLabels] = useState<LabelHint[]>([])
  const [selection, select] = useState<{ before: Profile; after: Profile }>()
  useEffect(() => {
    if (!enabled || hints) return
    const abort = new AbortController()
    void api<LabelHint[]>('/machine/labels', 'GET', undefined, abort.signal)
      .then((items) => {
        if (!abort.signal.aborted) setLabels(items)
      })
      // Older servers only support manual data entry.
      .catch(() => {})
    return () => abort.abort()
  }, [enabled, hints])
  const match = nameplateFor(data, hints ?? labels)
  const selected =
    selection &&
    (['manufacturer', 'model', 'variant', 'module', 'watts'] as const).every(
      (k) => selection.after[k] === data[k],
    )
      ? selection
      : undefined
  function changeIdentity(next: Profile) {
    if (selected && (next.manufacturer !== data.manufacturer || next.model !== data.model)) {
      select(undefined)
      const { variant, module, watts } = selected.before
      update({ ...next, variant, module, watts })
    } else update(next)
  }
  const choice =
    !enabled || (!match && !selected) ? null : (
      <div className="row wrap plate-choice">
        <div>
          <strong>
            {match
              ? match.manufacturer + ' ' + match.model + ' · ' + decimal(match.watts) + ' W'
              : data.manufacturer + ' · ' + data.module}
          </strong>
          <small>{t(match ? 'labelHintCheck' : 'labelHintApplied')}</small>
        </div>
        {match ? (
          <Button
            onClick={() => {
              const after = applyLabel(data, match)
              select({ before: data, after })
              update(after)
            }}
          >
            <Check />
            {t('labelHintApply')}
          </Button>
        ) : (
          selected && (
            <Button
              onClick={() => {
                const { manufacturer, model, variant, module, watts } = selected.before
                update({ ...data, manufacturer, model, variant, module, watts })
                select(undefined)
              }}
            >
              <Undo2 />
              {t('undo')}
            </Button>
          )
        )}
      </div>
    )
  return { choice, changeIdentity, clearLabel: () => select(undefined) }
}
