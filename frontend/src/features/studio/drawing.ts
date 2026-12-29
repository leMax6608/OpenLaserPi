import type { Shape, Raster } from './model'

export function localPath(o: Shape) {
  if (o.kind === 'rect') return 'M0 0H1V1H0Z'
  if (o.kind === 'ellipse') return 'M1 .5A.5 .5 0 1 1 0 .5A.5 .5 0 1 1 1 .5Z'
  if (o.kind === 'line') return 'M0 0L1 1'
  if (o.kind === 'polygon')
    return (
      'M' +
      Array.from({ length: o.sides }, (_, i) =>
        [
          0.5 + 0.5 * Math.cos((i * 2 * Math.PI) / o.sides),
          0.5 + 0.5 * Math.sin((i * 2 * Math.PI) / o.sides),
        ].join(' '),
      ).join('L') +
      'Z'
    )
  return outlinePath(o.paths)
}
export function outlinePath(paths: Shape['paths']) {
  return paths.map((p) => 'M' + p.map((point) => point.join(' ')).join('L')).join(' ')
}

export function objectTransform(o: Shape) {
  return (
    'translate(' +
    (o.x + o.width / 2) +
    ' ' +
    (o.y + o.height / 2) +
    ') rotate(' +
    o.rotation +
    ') scale(' +
    (o.mirrorX ? -o.width : o.width) +
    ' ' +
    (o.mirrorY ? -o.height : o.height) +
    ') translate(-.5 -.5)'
  )
}

// Draw only the bounded, decoded grayscale pixels returned by the importer.
export function sourcePixels(image: Raster) {
  const canvas = document.createElement('canvas')
  canvas.width = image.cols
  canvas.height = image.rows
  const ctx = canvas.getContext('2d')!
  const bitmap = ctx.createImageData(image.cols, image.rows)
  const values = atob(image.pixels)
  for (let i = 0; i < values.length; i++) {
    const j = i * 4
    bitmap.data[j] = bitmap.data[j + 1] = bitmap.data[j + 2] = values.charCodeAt(i)
    bitmap.data[j + 3] = 255
  }
  ctx.putImageData(bitmap, 0, 0)
  return canvas.toDataURL()
}
