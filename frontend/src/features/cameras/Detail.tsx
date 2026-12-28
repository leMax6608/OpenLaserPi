import { useState } from 'react'
import { ArrowDown, ArrowLeft, ArrowRight, ArrowUp } from 'lucide-react'
import { IconButton } from '../../components/ui'
import { useLang } from '../../locales'
import { percent, plotted } from './alignment'
import type { Mark, Draft } from './alignment'
import type { Corner } from './model'

const controls = [
  ['ArrowLeft', -1, 0, ArrowLeft, 'pixelLeft'],
  ['ArrowUp', 0, -1, ArrowUp, 'pixelUp'],
  ['ArrowDown', 0, 1, ArrowDown, 'pixelDown'],
  ['ArrowRight', 1, 0, ArrowRight, 'pixelRight'],
] as const

export default function Detail({
  point,
  src,
  pixels: [width, height],
  update,
  disabled,
}: {
  point: Mark
  src: string
  pixels: Corner
  update: (p: Partial<Draft>) => void
  disabled: boolean
}) {
  const { t, language } = useLang()
  const [open, toggle] = useState(() => window.matchMedia('(min-width: 680px)').matches)
  const visible = plotted(point) && width > 0 && height > 0
  const nudge = (dx: number, dy: number) => {
    if (disabled || !visible) return
    update({
      u: percent(point.u + dx / width, language),
      v: percent(point.v + dy / height, language),
    })
  }
  return (
    <details
      className="pixel-control"
      open={open}
      onToggle={(e) => toggle(e.currentTarget.open)}
      onKeyDown={(e) => {
        if (!open || !visible || e.altKey || e.metaKey || e.ctrlKey) return
        const direction = controls.find(([key]) => key === e.key)
        if (direction) {
          e.preventDefault()
          nudge(direction[1], direction[2])
        }
      }}
    >
      <summary>{t('pixelDetail')}</summary>
      <div className="pixel-view">
        {visible ? (
          <img
            draggable={false}
            src={src}
            style={{
              width: width * 4,
              height: height * 4,
              transform: 'translate(' + -point.u * 100 + '%,' + -point.v * 100 + '%)',
            }}
            alt=""
          />
        ) : (
          <small>{t('pixelChoose')}</small>
        )}
        {visible && <span />}
      </div>
      <div className="pixel-buttons">
        {controls.map(([key, x, y, Icon, label]) => (
          <IconButton
            key={key}
            label={t(label)}
            disabled={!visible || disabled}
            onClick={() => nudge(x, y)}
          >
            <Icon />
          </IconButton>
        ))}
      </div>
      <small>{t('pixelHelp')}</small>
    </details>
  )
}
