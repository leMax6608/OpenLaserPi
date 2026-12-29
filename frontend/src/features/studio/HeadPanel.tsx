import { useLayoutEffect, useRef, useState } from 'react'
import { ArrowLeft, LocateFixed, Move } from 'lucide-react'
import { useApp } from '../../components/context'
import { Position } from '../../components/Position'
import { Button } from '../../components/ui'
import { useLang } from '../../locales'
import { Manual } from '../machine/Manual'
import { manualAccess } from '../machine/manualAccess'
import './head.css'

export function HeadPanel({ close, place }: { close: () => void; place?: () => void }) {
  const { t } = useLang()
  const {
    status: { machine: m },
    online,
    canOperate,
  } = useApp()
  const { free, idle, reason } = manualAccess(m, online, canOperate)
  const [unit, setUnit] = useState('mm/min')
  const panel = useRef<HTMLElement>(null)

  useLayoutEffect(() => {
    const element = panel.current
    if (!element) return
    element.focus({ preventScroll: true })
    // Keep the jog cluster and readout together, even in phone landscape.
    const top = document.querySelector('.top')?.getBoundingClientRect().bottom ?? 0
    const compact = window.matchMedia('(max-width: 760px)').matches
    const space = compact ? Math.max(0, Math.min(196, window.innerHeight - top - 604)) : 0
    const delta = element.getBoundingClientRect().top - top - space
    if (compact || delta < 0 || window.innerHeight - top - delta < 365) window.scrollBy(0, delta)
  }, [])

  return (
    <section
      className="inspector manual-panel head-panel"
      aria-label={t('studioHead')}
      tabIndex={-1}
      ref={panel}
    >
      <div className="head-heading">
        <h2>
          <LocateFixed />
          {t('travelHere')}
        </h2>
        <Button variant="ghost" onClick={close}>
          <ArrowLeft /> {t('headDone')}
        </Button>
      </div>
      <Position inches={unit === 'in/min'} />
      {place && idle ? (
        <Button className="place-at-head" onClick={place}>
          <Move />
          {t('placeHead')}
        </Button>
      ) : (
        <small role="status">{t(reason ?? 'headTip')}</small>
      )}
      <Manual free={free} idle={idle} unit={unit} setUnit={setUnit} />
    </section>
  )
}
