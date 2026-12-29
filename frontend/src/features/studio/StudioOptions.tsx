import { useState, useEffect } from 'react'
import { createPortal } from 'react-dom'
import { CopyPlus, Download, Ellipsis, PanelRightClose, PanelRightOpen, Ruler } from 'lucide-react'
import { Button, IconButton, Modal } from '../../components/ui'
import { useLang } from '../../locales'

export function useCompactToolbar() {
  const [query] = useState(() => window.matchMedia('(max-width: 530px)'))
  const [compact, change] = useState(query.matches)
  useEffect(() => {
    const update = () => change(query.matches)
    update()
    query.addEventListener('change', update)
    return () => query.removeEventListener('change', update)
  }, [query])
  return compact
}

export function StudioOptions({
  name,
  configure,
  focusMode,
  toggleFocus,
  copy,
  download,
  blocked,
}: {
  name: string
  configure: () => void
  focusMode: boolean
  toggleFocus: () => void
  copy?: () => void
  download?: () => void
  blocked: boolean
}) {
  const { t } = useLang()
  const [open, show] = useState(false)
  const run = (action: () => void) => {
    show(false)
    action()
  }
  return (
    <>
      <IconButton
        label={t('more')}
        aria-haspopup="dialog"
        aria-expanded={open}
        onClick={() => show(true)}
      >
        <Ellipsis />
      </IconButton>
      {open &&
        createPortal(
          <Modal title={t('studioOptions')} close={() => show(false)}>
            <div className="studio-options">
              <bdi>{name}</bdi>
              <Button variant="ghost" onClick={() => run(configure)}>
                <Ruler /> {t('display')}
              </Button>
              <Button variant="ghost" onClick={() => run(toggleFocus)}>
                {focusMode ? <PanelRightOpen /> : <PanelRightClose />}{' '}
                {t(focusMode ? 'showInspector' : 'focusCanvas')}
              </Button>
              {copy && (
                <Button variant="ghost" disabled={blocked} onClick={() => run(copy)}>
                  <CopyPlus />
                  {t('saveCopy')}
                </Button>
              )}
              {download && (
                <Button variant="ghost" disabled={blocked} onClick={() => run(download)}>
                  <Download />
                  {t('guideDownload')}
                </Button>
              )}
            </div>
          </Modal>,
          document.body,
        )}
    </>
  )
}
