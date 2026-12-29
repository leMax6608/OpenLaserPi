import { qrRuns } from '../utils/qr'

export function QRCode({ matrix, label }: { matrix: boolean[][]; label: string }) {
  const size = matrix.length
  const path = qrRuns(matrix)
    .map(({ x, y, width }) => 'M' + x + ' ' + y + 'h' + width + 'v1h-' + width + 'z')
    .join('')
  return (
    <svg
      role="img"
      aria-label={label}
      viewBox={'0 0 ' + size + ' ' + size}
      width={size * 6}
      height={size * 6}
      className="qr-matrix"
      shapeRendering="crispEdges"
    >
      <rect fill="#fff" width={size} height={size} />
      <path d={path} fill="#000" />
    </svg>
  )
}
