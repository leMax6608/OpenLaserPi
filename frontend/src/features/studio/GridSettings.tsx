import { useState } from 'react'
import { Plus, Trash2 } from 'lucide-react'
import { Button, Field, IconButton, Modal } from '../../components/ui'
import { Decimal } from '../../components/Decimal'
import { useLang } from '../../locales'
import type { Design, Guide } from './model'
import { round } from './model'
export function GridSettings({
  project,
  align,
  setAlign,
  change,
  close,
}: {
  project: Design
  align: boolean
  setAlign: (value: boolean) => void
  change: (p: Design) => void
  close: () => void
}) {
  const { t } = useLang()
  const [p, set] = useState(project)
  const [enabled, enable] = useState(align)
  const [guide, move] = useState<Guide>({ axis: 'X', position: 20 })
  const scale = p.unit === 'mm' ? 1 : 25.4
  return (
    <Modal title={t('display')} close={close}>
      <div className="form-grid">
        <Field label={t('units')}>
          <select
            value={p.unit}
            onChange={(e) => set({ ...p, unit: e.target.value as Design['unit'] })}
          >
            <option>mm</option>
            <option>in</option>
          </select>
        </Field>
        <Decimal
          label={t('grid') + ' (mm)'}
          value={p.grid}
          min={0.1}
          max={100}
          change={(grid) => set({ ...p, grid })}
        />
      </div>
      <label className="check">
        <input
          type="checkbox"
          checked={p.snap}
          onChange={(e) => set({ ...p, snap: e.target.checked })}
        />
        {t('snapTip')}
      </label>
      <div className="stack small-gap">
        <label className="check">
          <input
            type="checkbox"
            checked={enabled}
            disabled={!p.snap}
            aria-describedby="studio-align-hint"
            onChange={(event) => enable(event.target.checked)}
          />
          {t('snapAlignment')}
        </label>
        <small id="studio-align-hint">{t('snapAlignmentHint')}</small>
      </div>
      <h3>{t('guides')}</h3>
      {p.guides.map((g, i) => (
        <div className="row between" key={i}>
          {g.axis} · {round(g.position / scale)} {p.unit}
          <IconButton
            label={t('delete')}
            onClick={() => set({ ...p, guides: p.guides.filter((_, k) => i !== k) })}
          >
            <Trash2 />
          </IconButton>
        </div>
      ))}
      <div className="form-grid">
        <Field label={t('axis')}>
          <select
            value={guide.axis}
            onChange={(e) => move({ ...guide, axis: e.target.value as Guide['axis'] })}
          >
            <option>X</option>
            <option>Y</option>
          </select>
        </Field>
        <Decimal
          label={t('position') + ' (' + p.unit + ')'}
          value={guide.position / scale}
          min={-10000 / scale}
          max={10000 / scale}
          change={(value) => move({ ...guide, position: round(value * scale) })}
        />
      </div>
      <Button
        onClick={() => set({ ...p, guides: [...p.guides, guide] })}
        disabled={p.guides.length >= 80}
      >
        <Plus />
        {t('newGuide')}
      </Button>
      <Field label={t('notes')}>
        <textarea
          maxLength={500}
          value={p.notes}
          onChange={(e) => set({ ...p, notes: e.target.value })}
        />
      </Field>
      <small>{t('studioDragHelp')}</small>
      <small>
        {t('shortcutHelp')} {t('studioPasteArt')}
      </small>
      <div className="row end">
        <Button onClick={close}>{t('cancel')}</Button>
        <Button
          variant="primary"
          onClick={() => {
            if (p !== project) change(p)
            if (align !== enabled) setAlign(enabled)
            close()
          }}
        >
          {t('apply')}
        </Button>
      </div>
    </Modal>
  )
}
