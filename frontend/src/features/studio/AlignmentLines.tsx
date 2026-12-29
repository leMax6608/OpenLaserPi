import type { Alignment, Movement } from './alignment'

// Extend guides just past the reference and the moving geometry, keeping marks
// constant in screen pixels and outside the canvas hit-testing surface.
export function AlignmentLines({
  basis,
  move,
  pixel,
}: {
  basis: Alignment
  move: Movement
  pixel: number
}) {
  const {
    x,
    y,
    delta: [dx, dy],
  } = move
  if (!x && !y) return null
  const gap = 9 * pixel
  return (
    <g className="studio-alignment" pointerEvents="none" aria-hidden="true">
      {x && (
        <line
          data-align-x={x.side}
          x1={x.line}
          x2={x.line}
          y1={Math.min(basis.source.minY + dy, x.target.minY) - gap}
          y2={Math.max(basis.source.maxY + dy, x.target.maxY) + gap}
          vectorEffect="non-scaling-stroke"
        />
      )}
      {y && (
        <line
          data-align-y={y.side}
          y1={y.line}
          y2={y.line}
          x1={Math.min(basis.source.minX + dx, y.target.minX) - gap}
          x2={Math.max(basis.source.maxX + dx, y.target.maxX) + gap}
          vectorEffect="non-scaling-stroke"
        />
      )}
      {x && y && <circle cx={x.line} cy={y.line} r={3.5 * pixel} strokeWidth={pixel * 1.5} />}
    </g>
  )
}
