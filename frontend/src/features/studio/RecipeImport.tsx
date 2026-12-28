import { useState } from 'react'
import { post } from '../../api/http'
import { useApp } from '../../components/context'
import { Button, Modal } from '../../components/ui'
import { useLang } from '../../locales'
import { stockLabel, stockNumber } from './materials'
import { operationName, recipeLabel, type Recipe } from './model'
import { RecipeVisibility } from './RecipeVisibility'

export function RecipeImport({
  rows,
  close,
  done,
}: {
  rows: Recipe[]
  close: () => void
  done: (personal: boolean) => Promise<void>
}) {
  const { t, language } = useLang()
  const { action, online } = useApp()
  const [personal, pick] = useState(true)
  const [stars, keep] = useState(true)
  const [checked, select] = useState(() => rows.map(() => true))
  const [busy, working] = useState(false)
  const count = checked.filter(Boolean).length
  async function submit() {
    if (!count || !online || busy) return
    working(true)
    await action(async () => {
      await post('/materials/import', {
        version: 1,
        presets: rows
          .filter((_, index) => checked[index])
          .map((data) => ({ ...data, personal, favorite: stars && data.favorite })),
      })
      close()
      await done(personal)
    }, t('saved'))
    working(false)
  }
  return (
    <Modal title={t('materialReview')} close={close} wide>
      <div className="stack">
        <p>{t('materialReviewHint')}</p>
        <div className="row between">
          <label className="check">
            <input
              type="checkbox"
              checked={count === rows.length}
              onChange={(e) => select(rows.map(() => e.target.checked))}
            />
            {t('materialImportAll')}
          </label>
          {rows.some((r) => r.favorite) && (
            <label className="check">
              <input type="checkbox" checked={stars} onChange={(e) => keep(e.target.checked)} />
              {t('materialKeepStars')}
            </label>
          )}
        </div>
        <div className="recipe-import">
          {rows.map((r, i) => {
            const p = r.settings
            return (
              <div key={i}>
                <label className="check">
                  <input
                    type="checkbox"
                    checked={checked[i]}
                    onChange={() => select((current) => current.map((v, k) => (i === k ? !v : v)))}
                  />
                  <b>
                    {r.favorite && stars && '★ '}
                    {recipeLabel(r, t)}
                  </b>
                </label>
                <small>
                  {[
                    stockLabel(r, language),
                    t(operationName(p.operation)),
                    stockNumber(p.speed, language) + ' ' + p.unit,
                    stockNumber(p.power, language) + ' %',
                    p.passes + '×',
                    p.air && t('air'),
                    t(r.status),
                  ]
                    .filter(Boolean)
                    .join(' · ')}
                </small>
                <small>
                  {[r.supplier, r.description, r.notes, r.source].filter(Boolean).join(' · ')}
                </small>
              </div>
            )
          })}
        </div>
        <RecipeVisibility personal={personal} change={pick} />
        <div className="row end">
          <Button onClick={close}>{t('cancel')}</Button>
          <Button
            variant="primary"
            onClick={() => void submit()}
            disabled={!count || !online || busy}
          >
            {t('materialImportCount', { count })}
          </Button>
        </div>
      </div>
    </Modal>
  )
}
