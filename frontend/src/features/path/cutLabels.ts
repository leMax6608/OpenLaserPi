import type { Segment } from '../../api/types'

// Ranges are inclusive compiler block numbers. A sampled preview can have
// gaps. Never assign a missing contour to an adjacent sampled segment.
export function cutLabels(
  segments: Segment[],
  steps: { first: number; last: number }[],
  layer: number,
  travel: boolean,
  burn: boolean,
) {
  const anchors: { order: number; x: number; y: number }[] = []
  let cursor = 0
  for (const [order, step] of steps.entries()) {
    while (cursor < segments.length && segments[cursor][6] < step.first) cursor++
    let anchor
    for (; cursor < segments.length && segments[cursor][6] <= step.last; cursor++) {
      const segment = segments[cursor]
      if (layer !== -1 && segment[7] !== layer) continue
      if (segment[4] ? !burn : !travel) continue
      // The first travel ends on the contour. Later segments are on it.
      if (!anchor) anchor = { order: order + 1, x: segment[2], y: segment[3] }
    }
    if (anchor) anchors.push(anchor)
  }
  return anchors
}
