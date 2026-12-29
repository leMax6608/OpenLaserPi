import { useState } from 'react'
import {
  ArrowLeft,
  ArrowRight,
  BetweenHorizontalStart,
  Check,
  CornerUpRight,
  FlipHorizontal,
  Minus,
  PenTool,
  Scissors,
  Trash2,
} from 'lucide-react'
import { Button, IconButton, Notice, Modal } from '../../components/ui'
import { Decimal } from '../../components/Decimal'
import { useLang } from '../../locales'
import type { Design, Shape } from './model'
import { effective, round } from './model'
import { localToWork } from './plane'
import type { NodeTool } from './useNodes'
import { MAX_MARKS } from './nodes'

export function NodeEntry({
  object,
  tool,
  disabled,
}: {
  object: Shape
  tool: NodeTool
  disabled: boolean
}) {
  const { t } = useLang()
  if (object.kind === 'image') return null
  return (
    <div className="node-entry stack small-gap">
      <Button disabled={disabled} onClick={() => tool.enter(object)}>
        <PenTool />
        {t(object.kind === 'path' ? 'nodes' : 'nodesConvert')}
      </Button>
      {object.kind !== 'path' && <small>{t('nodesConvertHint')}</small>}
    </div>
  )
}

export function NodeEditor({
  project,
  tool,
  invalid,
}: {
  project: Design
  tool: NodeTool
  invalid: boolean
}) {
  const { t, number } = useLang()
  const [dialog, open] = useState<'split' | 'remove'>()
  const { active, shape, seek, perform, move } = tool
  if (!active || !shape) return null
  const {
    path,
    k,
    index,
    count,
    closed,
    position: [x, y],
  } = active
  const [u, v] = path[index]
  const unit = project.unit
  const factor = unit === 'in' ? 25.4 : 1
  const at = (index: number) => seek({ path: k, index: (index + count) % count })
  const layer = project.layers.find((l) => l.id === shape.layer)!
  const next = path[index + 1] ? localToWork(shape, path[index + 1]) : null
  const change = (x: number, y: number) => move([x, y])
  const dismiss = () => open(undefined)
  return (
    <fieldset className="node-editor stack" aria-label={t('nodes')}>
      <div className="row between">
        <b>{t('nodes')}</b>
        <Button onClick={tool.exit} disabled={invalid} variant="primary">
          <Check />
          {t('done')}
        </Button>
      </div>
      <div className="row between small-gap">
        <IconButton label={t('nodeBefore')} disabled={invalid} onClick={() => at(index - 1)}>
          <ArrowLeft />
        </IconButton>
        <span role="status">
          {t('nodesStatus', { path: k + 1, paths: shape.paths.length, index: index + 1, count })}
        </span>
        <IconButton label={t('nodeAfter')} disabled={invalid} onClick={() => at(index + 1)}>
          <ArrowRight />
        </IconButton>
      </div>
      <div className="form-grid" key={k + '-' + index}>
        <Decimal
          label={t('pathNumber')}
          value={k + 1}
          min={1}
          max={shape.paths.length}
          step={1}
          disabled={shape.paths.length === 1}
          change={(i) => seek({ path: i - 1, index: 0 })}
        />
        <Decimal
          label={t('point')}
          value={index + 1}
          min={1}
          max={count}
          step={1}
          change={(i) => at(i - 1)}
        />
        <Decimal
          label={t('nodeX', { unit })}
          value={round(x / factor)}
          change={(a) => change(round(a * factor), y)}
          min={-10000 / factor}
          max={10000 / factor}
        />
        <Decimal
          label={t('nodeY', { unit })}
          value={round(y / factor)}
          change={(b) => change(x, round(b * factor))}
          min={-10000 / factor}
          max={10000 / factor}
        />
      </div>
      <small>
        {t(closed ? 'nodesClosed' : 'nodesOpened')}
        {next && (
          <>
            {' '}
            · {t('nodesLine')}{' '}
            {number(Math.hypot(next[0] - x, next[1] - y) / factor, ' ' + unit, 3)}
          </>
        )}
      </small>
      {!closed && effective(shape, layer).operation === 'fill' && (
        <Notice>{t('nodesOpenHint')}</Notice>
      )}
      <div className="node-actions">
        <Button disabled={invalid || !next} onClick={() => perform('insert')}>
          <BetweenHorizontalStart />
          {t('nodesInsert')}
        </Button>
        <Button disabled={invalid || count <= (closed ? 3 : 2)} onClick={() => perform('delete')}>
          <Minus />
          {t('nodesDelete')}
        </Button>
        <Button disabled={invalid || count < 3} onClick={() => perform('toggle')}>
          {t(closed ? 'nodesOpen' : 'nodesClose')}
        </Button>
        <Button disabled={invalid || !closed || !index} onClick={() => perform('start')}>
          <CornerUpRight />
          {t('nodesStart')}
        </Button>
        <Button disabled={invalid} onClick={() => perform('reverse')}>
          <FlipHorizontal />
          {t('nodesReverse')}
        </Button>
      </div>
      <small>{t('nodesHelp')}</small>
      {count > MAX_MARKS && <small>{t('nodesLimit')}</small>}
      {shape.paths.length > 1 && (
        <div className="node-actions">
          <Button disabled={invalid} onClick={() => open('split')}>
            <Scissors />
            {t('nodesSeparate')}
          </Button>
          <Button disabled={invalid} onClick={() => open('remove')}>
            <Trash2 />
            {t('nodesRemove')}
          </Button>
        </div>
      )}
      <details>
        <summary>{t('nodesLocal')}</summary>
        <div className="form-grid">
          <Decimal
            label="X (%)"
            value={round(u * 100)}
            min={0}
            max={100}
            change={(a) => tool.local([a / 100, v])}
          />
          <Decimal
            label="Y (%)"
            value={round(v * 100)}
            min={0}
            max={100}
            change={(b) => tool.local([u, b / 100])}
          />
        </div>
        <small>{t('nodesDirection')}</small>
      </details>
      {dialog && (
        <Modal title={t(dialog === 'split' ? 'nodesSeparate' : 'nodesRemove')} close={dismiss}>
          <div className="stack">
            <p>
              {t(dialog === 'split' ? 'nodesExtractHint' : 'nodesRemoveHint', { index: k + 1 })}
            </p>
            <div className="row">
              <Button onClick={dismiss}>{t('cancel')}</Button>
              <Button
                variant={dialog === 'split' ? 'primary' : 'danger'}
                onClick={() => {
                  if (dialog === 'split') tool.extract()
                  else perform('removePath')
                  dismiss()
                }}
              >
                {t('confirm')}
              </Button>
            </div>
          </div>
        </Modal>
      )}
    </fieldset>
  )
}
