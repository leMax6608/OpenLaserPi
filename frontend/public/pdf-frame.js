// @ts-check
// This document is sandboxed by HTTP policy as well as by its parent.
// Receive one file on a private channel. Never insert document content into the DOM.
/** @param {string} source */
function script(source) {
  return URL.createObjectURL(new Blob([source], { type: 'text/javascript' }))
}

if (parent !== window) {
  // A dedicated channel keeps document bytes off the global window message bus.
  // Only the application origin can receive the other end of the channel.
  const { port1: port, port2: upstream } = new MessageChannel()
  port.addEventListener(
    'message',
    async (event) => {
      if (event.data?.type !== 'olp-document') return
      let bootstrap
      let reader
      let parser
      let worker
      // Report only a fixed failure category. Never forward PDF.js messages or input.
      let failure = 'pdfEngine'
      try {
        port.postMessage({ stage: 'reader' })
        const { documentBytes, engine, protocol, pageNumber, resolution } = event.data
        if (
          !(documentBytes instanceof ArrayBuffer) ||
          documentBytes.byteLength > 4 * 1024 ** 2 ||
          !Number.isInteger(pageNumber) ||
          pageNumber < 1 ||
          pageNumber > 80 ||
          ![256, 512, 768, 1000].includes(resolution) ||
          typeof engine !== 'string' ||
          typeof protocol !== 'string'
        )
          throw new Error()
        reader = script(engine)
        parser = script(protocol)
        /** @type {typeof import('pdfjs-dist')} */
        const pdf = await import(reader)
        port.postMessage({ stage: 'processor' })
        failure = 'pdfWorker'
        // A module worker's initial request may be denied on an opaque origin.
        // Import the packaged module in a classic worker and wait for PDF.js.
        bootstrap = script(
          'import(' + JSON.stringify(parser) + ").catch(()=>postMessage({action:'failure'}))",
        )
        const channel = new Worker(bootstrap)
        worker = channel
        await new Promise((resolve, reject) => {
          channel.onmessage = ({ data }) => {
            if (data?.action === 'ready') resolve(true)
            else reject(new Error())
          }
          channel.onerror = () => reject(new Error())
        })
        channel.onmessage = null
        channel.onerror = () => port.postMessage({ error: 'pdfWorker' })
        pdf.GlobalWorkerOptions.workerPort = worker
        port.postMessage({ stage: 'checking' })
        failure = 'pdfFailed'
        const task = pdf.getDocument({
          data: new Uint8Array(documentBytes),
          stopAtErrors: true,
          disableFontFace: true,
          disableWorkerRendering: true,
          useSystemFonts: false,
          useWasm: false,
          enableXfa: false,
          disableRange: true,
          disableStream: true,
          disableAutoFetch: true,
          useWorkerFetch: false,
          maxImageSize: 6000000,
          canvasMaxAreaInBytes: 24000000,
          verbosity: 0,
        })
        task.onPassword = () => {
          port.postMessage({ error: 'pdfRestricted' })
          void task.destroy()
        }
        const doc = await task.promise
        if (
          doc.numPages > 80 ||
          doc.numPages < pageNumber ||
          doc.isPureXfa ||
          (await doc.getJSActions()) ||
          (await doc.getAttachments()) ||
          (await doc.getFieldObjects())
        ) {
          port.postMessage({ error: 'pdfRestricted' })
          return
        }
        const page = await doc.getPage(pageNumber)
        if ((await page.getJSActions()) || (await page.getAnnotations()).length) {
          port.postMessage({ error: 'pdfRestricted' })
          return
        }
        const box = page.getViewport({ scale: 1 })
        const width = (box.width * 25.4) / 72
        const height = (box.height * 25.4) / 72
        if (!(width >= 0.1 && width <= 5000 && height >= 0.1 && height <= 5000)) throw new Error()
        const viewport = page.getViewport({ scale: resolution / Math.max(box.width, box.height) })
        port.postMessage({ stage: 'rendering' })
        const canvas = document.createElement('canvas')
        canvas.width = Math.max(1, Math.round(viewport.width))
        canvas.height = Math.max(1, Math.round(viewport.height))
        await page.render({
          canvas,
          viewport,
          // Print intent avoids waiting for animation frames in a hidden document.
          intent: 'print',
          background: 'white',
          annotationMode: pdf.AnnotationMode.DISABLE,
        }).promise
        const ctx = canvas.getContext('2d')
        if (!ctx) throw new Error()
        const { data } = ctx.getImageData(0, 0, canvas.width, canvas.height)
        const pixels = new Uint8Array(canvas.width * canvas.height)
        for (let i = 0; i < pixels.length; i++) {
          pixels[i] = Math.round(
            data[4 * i] * 0.299 + data[4 * i + 1] * 0.587 + data[4 * i + 2] * 0.114,
          )
        }
        port.postMessage(
          {
            cols: canvas.width,
            rows: canvas.height,
            pixels: pixels.buffer,
            width,
            height,
            pages: doc.numPages,
          },
          [pixels.buffer],
        )
        await task.destroy()
      } catch {
        port.postMessage({ error: failure })
      } finally {
        worker?.terminate()
        if (bootstrap) URL.revokeObjectURL(bootstrap)
        if (reader) URL.revokeObjectURL(reader)
        if (parser) URL.revokeObjectURL(parser)
        port.close()
      }
    },
    { once: true },
  )

  port.start()
  parent.postMessage({ type: 'olp-pdf-ready' }, new URL(location.href).origin, [upstream])
}
