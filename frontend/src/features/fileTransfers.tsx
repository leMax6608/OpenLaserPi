import { useEffect, useRef, useState } from 'react'
import { ArrowRight, RefreshCw, X } from 'lucide-react'
import { ApiError, PreviousSession } from '../api/http'
import type { Asset } from '../api/types'
import { useApp } from '../components/context'
import { Button, IconButton, Notice } from '../components/ui'
import { describe, useLang } from '../locales'
import { libraryRoute, uploadFile } from './openFile'

type Failed = { file: File; error: unknown }
type Batch = {
  folder: string
  instance: string
  total: number
  accepted: number
  rejected: Failed[]
  remaining: File[]
  renamed: { from: string; to: string }[]
  design?: Asset
}
type Progress = { name: string; count: number; stopping: boolean }
const batchLimit = 250

type Send = { stop: boolean }

// File objects live only in this view. Closing the page or changing accounts
// retires the unsent tail. A submitted request may already have reached the Pi.
export function useFileTransfers(
  folder: string,
  setBusy: (busy: boolean) => void,
  complete: (program?: Asset) => void,
) {
  const { t } = useLang()
  const {
    canOperate,
    online,
    notify,
    navigate,
    user,
    status: { instance },
  } = useApp()
  const [report, display] = useState<Batch>()
  const [progress, advance] = useState<Progress>()
  const active = useRef<Send | null>(null)
  useEffect(() => {
    display(undefined)
    advance(undefined)
    setBusy(false)
    return () => {
      active.current = null
    }
  }, [instance, user.id, canOperate, setBusy])
  useEffect(() => {
    if (!online && active.current) active.current.stop = true
  }, [online])

  async function send(files: File[], start: Batch) {
    if (!online || !canOperate || active.current || !files.length || start.instance !== instance)
      return
    const token = { stop: false }
    active.current = token
    setBusy(true)
    const result: Batch = {
      ...start,
      remaining: [],
      rejected: [...start.rejected],
      renamed: [...start.renamed],
    }
    display(start)
    let program: Asset | undefined
    try {
      for (let index = 0; index < files.length; index++) {
        if (active.current !== token) return
        if (token.stop) {
          result.remaining = files.slice(index)
          break
        }
        const file = files[index]
        advance({
          name: file.name,
          count: result.accepted + result.rejected.length,
          stopping: false,
        })
        try {
          const saved = await uploadFile(file, result.folder)
          result.accepted++
          if (file.name !== saved.name) result.renamed.push({ from: file.name, to: saved.name })
          if (start.total === 1) {
            if (saved.kind === 'design') result.design = saved
            else program = saved
          }
        } catch (error) {
          if (error instanceof PreviousSession) {
            if (active.current === token) display(undefined)
            return
          }
          result.rejected.push({ file, error })
          if (error instanceof ApiError && [0, 401, 403, 429, 503].includes(error.status))
            token.stop = true
        }
      }
      if (active.current !== token) return
      display(program && !result.renamed.length ? undefined : result)
      complete(program)
      if (!program && result.accepted === result.total) notify(t('saved'))
    } finally {
      if (active.current === token) {
        active.current = null
        setBusy(false)
        advance(undefined)
      }
    }
  }

  function upload(files: File[]) {
    if (files.length > batchLimit) return notify(t('fileBatchLimit', { count: batchLimit }), true)
    void send(files, {
      folder: folder === '*' ? '' : folder,
      instance,
      total: files.length,
      accepted: 0,
      rejected: [],
      remaining: [],
      renamed: [],
    })
  }

  const batch = report?.instance === instance ? report : undefined
  const design = batch?.design
  const stop = () => {
    if (!active.current) return
    active.current.stop = true
    advance((old) => old && { ...old, stopping: true })
  }
  const feedback = batch && canOperate && (
    <section className="file-receipt" aria-label={t('fileTransferSummary')}>
      <div className="row between">
        <div className="grow">
          <strong role="status">
            {progress
              ? t('uploadPosition', { current: progress.count + 1, total: batch.total })
              : t('uploadComplete', { count: batch.accepted, total: batch.total })}
          </strong>
          <small>
            {' '}
            · <bdi>{batch.folder || t('rootFolder')}</bdi>
          </small>
        </div>
        {progress ? (
          progress.count + 1 < batch.total && (
            <Button disabled={progress.stopping} onClick={stop}>
              {t(progress.stopping ? 'uploadStopping' : 'uploadStop')}
            </Button>
          )
        ) : (
          <>
            {design && (
              <Button disabled={!online} onClick={() => navigate(libraryRoute(design))}>
                {t('openStudio')}
                <ArrowRight />
              </Button>
            )}
            <IconButton label={t('close')} onClick={() => display(undefined)}>
              <X />
            </IconButton>
          </>
        )}
      </div>
      {progress ? (
        <>
          <bdi>{progress.name}</bdi>
          <progress
            aria-label={t('fileTransferSummary')}
            value={progress.count}
            max={batch.total}
          />
        </>
      ) : (
        <>
          {batch.renamed.length > 0 && (
            <details>
              <summary>{t('uploadNames', { count: batch.renamed.length })}</summary>
              {batch.renamed.map((entry, i) => (
                <div key={i}>
                  <bdi>{entry.from}</bdi> → <bdi>{entry.to}</bdi>
                </div>
              ))}
            </details>
          )}
          {batch.remaining.length > 0 && (
            <div className="row between">
              <span>{t('uploadRemaining', { count: batch.remaining.length })}</span>
              <Button
                disabled={!online}
                onClick={() => void send(batch.remaining, { ...batch, remaining: [] })}
              >
                {t('uploadContinue')}
              </Button>
            </div>
          )}
          {batch.rejected.length > 0 && (
            <Notice tone="warning" alert>
              <div className="upload-issues">
                <strong>{t('filesUploadFailed', { count: batch.rejected.length })}</strong>
                <ul>
                  {batch.rejected.map(({ file, error }, i) => (
                    <li key={i}>
                      <bdi>{file.name}</bdi> · {describe(error, t)}
                    </li>
                  ))}
                </ul>
                {!batch.remaining.length && (
                  <Button
                    disabled={!online}
                    onClick={() =>
                      void send(
                        batch.rejected.map((r) => r.file),
                        { ...batch, rejected: [] },
                      )
                    }
                  >
                    <RefreshCw />
                    {t('uploadRetry')}
                  </Button>
                )}
              </div>
            </Notice>
          )}
        </>
      )}
    </section>
  )
  return { upload, feedback }
}
