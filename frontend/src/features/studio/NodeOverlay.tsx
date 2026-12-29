import { memo } from 'react'
import type { Shape } from './model'
import { contour, markers, type Cursor } from './nodes'
import { localToWork } from './plane'
import type { View } from './useCanvas'

export const NodeOverlay = memo(
  function NodeOverlay({
    object: o,
    cursor,
    pixel,
    view,
  }: {
    object: Shape
    cursor: Cursor
    pixel: number
    view: View
  }) {
    const { path, index, position, closed, count } = contour(o, cursor)
    const before = index > 0 ? path[index - 1] : closed ? path[count - 1] : undefined
    const to = path[index + 1]
    return (
      <g className="node-overlay" aria-hidden="true">
        {[before, to].map((p, i) => {
          if (!p) return null
          const [x, y] = localToWork(o, p)
          return (
            <line
              key={i}
              x1={position[0]}
              y1={position[1]}
              x2={x}
              y2={y}
              stroke="var(--accent-strong)"
              strokeWidth={i === 0 ? 2 : 3}
              strokeDasharray={i === 0 ? '5 4' : undefined}
              vectorEffect="non-scaling-stroke"
            />
          )
        })}
        {markers(o, cursor, view, pixel).map(({ i, position: [x, y] }) => (
          <g
            key={i}
            transform={'translate(' + x + ' ' + y + ') scale(' + pixel + ')'}
            data-vertex={i}
            data-active={index === i}
          >
            {i === index && <circle r={10} stroke="var(--surface)" strokeWidth={2} fill="none" />}
            {i === 0 ? (
              <rect x={-5} y={-5} width={10} height={10} rx={1} strokeWidth={2} />
            ) : (
              <circle r={index === i ? 6 : 4.5} strokeWidth={2} />
            )}
          </g>
        ))}
      </g>
    )
  },
  (a, b) =>
    a.object === b.object &&
    a.pixel === b.pixel &&
    a.cursor.path === b.cursor.path &&
    a.cursor.index === b.cursor.index &&
    a.view.x === b.view.x &&
    a.view.y === b.view.y &&
    a.view.width === b.view.width &&
    a.view.height === b.view.height,
)
