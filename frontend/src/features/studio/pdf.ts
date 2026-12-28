import engineUrl from 'pdfjs-dist/build/pdf.min.mjs?url'
import protocolUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url'
import { ApiError } from '../../api/http'
import type { Raster } from './model'

export type ConversionStage = 'reader' | 'processor' | 'checking' | 'rendering'

export interface RasterPage {
  image: Raster
  pages: number
  width: number
  height: number
}

export function converterError(code: unknown) {
  if (code === 'pdfRestricted' || code === 'pdfWorker' || code === 'pdfEngine')
    return new ApiError(code)
  return new ApiError('pdfFailed')
}

export function pixels(
  data: {
    cols: number
    rows: number
    pixels: ArrayBuffer
    pages: number
    width: number
    height: number
  },
  page: number,
): RasterPage {
  const { cols, rows, width, height, pages } = data
  if (
    ![cols, rows].every((n) => Number.isInteger(n) && n >= 1 && n <= 1000) ||
    ![width, height].every((n) => Number.isFinite(n) && n >= 0.1 && n <= 5000) ||
    !Number.isInteger(pages) ||
    pages < page ||
    pages > 80 ||
    !(data.pixels instanceof ArrayBuffer) ||
    cols * rows !== data.pixels.byteLength
  )
    throw new ApiError('pdfFailed')
  const view = new Uint8Array(data.pixels)
  let raw = ''
  for (let i = 0; i < view.length; i += 8192)
    raw += String.fromCharCode(...view.subarray(i, i + 8192))
  return { image: { cols, rows, pixels: btoa(raw) }, pages, width, height }
}

async function source(url: string, signal: AbortSignal) {
  const res = await fetch(url, {
    signal: AbortSignal.any([signal, AbortSignal.timeout(30000)]),
    credentials: 'omit',
    mode: 'same-origin',
    redirect: 'error',
  }).catch(() => {
    throw new ApiError('pdfEngine')
  })
  if (!res.ok) throw new ApiError('pdfEngine')
  return res.text()
}

// Only prebuilt application scripts are loaded. The file never enters a URL or request.
export async function renderPage(
  file: File,
  pageNumber: number,
  resolution: number,
  signal: AbortSignal,
  advance: (step: ConversionStage) => void,
) {
  if (file.size > 4194304) throw new ApiError('pdfLimit')
  if ((await file.slice(0, 5).text()) !== '%PDF-') throw new ApiError('pdfFailed')
  const [engine, protocol, documentBytes] = await Promise.all([
    source(engineUrl, signal),
    source(protocolUrl, signal),
    file.arrayBuffer(),
  ])
  signal.throwIfAborted()
  let channel: MessagePort | undefined
  const frame = document.createElement('iframe')
  // Keep the frame out of the accessibility tree without suspending its document.
  frame.setAttribute('aria-hidden', 'true')
  frame.tabIndex = -1
  Object.assign(frame.style, {
    position: 'fixed',
    inset: '0 auto auto 0',
    width: '1px',
    height: '1px',
    opacity: '0',
    pointerEvents: 'none',
    border: '0',
  })
  frame.setAttribute('sandbox', 'allow-scripts')
  frame.referrerPolicy = 'no-referrer'
  const lifetime = new AbortController()
  try {
    return await new Promise<RasterPage>((resolve, reject) => {
      let timeout = 'pdfTimeout'
      const fail = () => reject(new ApiError(timeout))
      const deadline = AbortSignal.any([signal, AbortSignal.timeout(15000)])
      deadline.addEventListener('abort', fail, { once: true, signal: lifetime.signal })
      function ready(message: MessageEvent) {
        if (
          channel ||
          message.source !== frame.contentWindow ||
          message.origin !== 'null' ||
          message.data?.type !== 'olp-pdf-ready' ||
          message.ports.length !== 1
        )
          return
        channel = message.ports[0]
        timeout = 'pdfEngine'
        channel.onmessage = (event) => {
          try {
            if (event.data?.error) throw converterError(event.data.error)
            const stage = event.data?.stage
            if (
              stage === 'reader' ||
              stage === 'processor' ||
              stage === 'checking' ||
              stage === 'rendering'
            ) {
              timeout =
                stage === 'reader'
                  ? 'pdfEngine'
                  : stage === 'processor'
                    ? 'pdfWorker'
                    : 'pdfTimeout'
              advance(stage)
              return
            }
            resolve(pixels(event.data, pageNumber))
          } catch (e) {
            reject(e instanceof ApiError ? e : new ApiError('pdfFailed'))
          }
        }
        channel.onmessageerror = fail
        channel.postMessage(
          { type: 'olp-document', engine, protocol, documentBytes, pageNumber, resolution },
          [documentBytes],
        )
      }
      window.addEventListener('message', ready, { signal: lifetime.signal })
      frame.onerror = fail
      frame.src = '/pdf-frame.html'
      document.body.append(frame)
    })
  } finally {
    lifetime.abort()
    channel?.close()
    frame.remove()
  }
}
