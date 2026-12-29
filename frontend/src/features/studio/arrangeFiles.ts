import type { Region } from './placement'

export type Size = { width: number; height: number }
export type Placed = Size & { x: number; y: number }
export type Layout = Placed & { items: Placed[]; columns: number; rows: number; scale: number }

// Search in whole 0.0001 mm steps, rounding obstacles outwards. Generated
// positions are still only drawing coordinates. The server checks motion.
export const maxBatch = 12
const units = 10000
const down = (v: number) => Math.floor(v * units + 1e-7)
const up = (v: number) => Math.ceil(v * units - 1e-7)
const width = (r: Region) => r.maxX - r.minX
const height = (r: Region) => r.maxY - r.minY
const surface = (r: Region) => width(r) * height(r)

function subtract(area: Region, obstacle: Region, output: Region[]) {
  const { minX, minY, maxX, maxY } = obstacle
  if (area.maxX <= minX || area.maxY <= minY || area.minX >= maxX || area.minY >= maxY) {
    output.push(area)
    return
  }
  if (minX > area.minX) output.push({ ...area, maxX: minX })
  if (maxX < area.maxX) output.push({ ...area, minX: maxX })
  if (minY > area.minY) output.push({ ...area, maxY: minY })
  if (maxY < area.maxY) output.push({ ...area, minY: maxY })
}

// Retain a bounded set of maximal rectangles. Trimming may miss a usable
// opening in a crowded design, but never returns occupied space as empty.
function vacant(region: Region, occupied: Region[], gap: number) {
  let options = [region]
  for (const box of occupied) {
    const obstacle = {
      minX: down(box.minX) - gap,
      minY: down(box.minY) - gap,
      maxX: up(box.maxX) + gap,
      maxY: up(box.maxY) + gap,
    }
    const parts: Region[] = []
    for (const area of options) subtract(area, obstacle, parts)
    if (!parts.length) return []
    if (parts.length === options.length && parts.every((r, i) => r === options[i])) continue
    options = []
    for (const r of parts.sort((a, b) => surface(b) - surface(a))) {
      if (
        options.some(
          (v) => v.minX <= r.minX && v.maxX >= r.maxX && v.minY <= r.minY && v.maxY >= r.maxY,
        )
      )
        continue
      options.push(r)
      if (options.length === 96) break
    }
  }
  return options
}

function prefixes(sizes: number[], gap: number) {
  let sum = 0
  const offsets = sizes.map((n) => {
    const start = sum
    sum += n + gap
    return start
  })
  return { offsets, total: sum - gap }
}

export function arrangeFiles(
  region: Region,
  occupied: Region[],
  sizes: Size[],
  gap: number,
  columns: number,
  fit: boolean,
): Layout | undefined {
  if (
    !Number.isInteger(columns) ||
    columns < 0 ||
    columns > sizes.length ||
    !Number.isFinite(gap) ||
    gap < 0 ||
    gap > 500 ||
    sizes.length < 1 ||
    sizes.length > maxBatch ||
    sizes.some((s) => !(s.width > 0 && s.height > 0 && Number.isFinite(s.width + s.height))) ||
    ![region, ...occupied].every(
      (r) =>
        Number.isFinite(r.minX + r.minY + r.maxX + r.maxY) && r.minX <= r.maxX && r.minY <= r.maxY,
    )
  )
    return
  const box = {
    minX: up(region.minX),
    minY: up(region.minY),
    maxX: down(region.maxX),
    maxY: down(region.maxY),
  }
  if (width(box) <= 0 || height(box) <= 0) return
  const spacing = up(gap)
  const rooms = vacant(box, occupied, spacing)
  if (!rooms.length) return
  const cx = (box.minX + box.maxX) / 2
  const cy = (box.minY + box.maxY) / 2

  function place(scale: number) {
    const sizesAtScale = sizes.map(({ width, height }) => ({
      width: width * (scale / units),
      height: height * (scale / units),
    }))
    let best: Layout | undefined
    let bestScore = Infinity
    for (let n = columns || 1; n <= (columns || sizes.length); n++) {
      const rows = Math.ceil(sizes.length / n)
      const widths = Array<number>(n).fill(0)
      const heights = Array<number>(rows).fill(0)
      sizesAtScale.forEach((s, i) => {
        const row = Math.floor(i / n)
        widths[i % n] = Math.max(widths[i % n], up(s.width))
        heights[row] = Math.max(heights[row], up(s.height))
      })
      const across = prefixes(widths, spacing)
      const downwards = prefixes(heights, spacing)
      const w = across.total
      const h = downwards.total
      for (const room of rooms) {
        if (w > width(room) || h > height(room)) continue
        const x = Math.max(room.minX, Math.min(room.maxX - w, Math.round(cx - w / 2)))
        const y = Math.max(room.minY, Math.min(room.maxY - h, Math.round(cy - h / 2)))
        const score =
          Math.max(w / width(box), h / height(box)) +
          Math.hypot((x + w / 2 - cx) / width(box), (y + h / 2 - cy) / height(box))
        if (score >= bestScore) continue
        bestScore = score
        best = {
          x: x / units,
          y: y / units,
          width: w / units,
          height: h / units,
          columns: n,
          rows,
          scale: scale / units,
          items: sizesAtScale.map((s, i) => {
            const row = Math.floor(i / n)
            const col = i % n
            return {
              ...s,
              x: (x + across.offsets[col] + Math.floor((widths[col] - up(s.width)) / 2)) / units,
              y:
                (y +
                  h -
                  downwards.offsets[row] -
                  heights[row] +
                  Math.floor((heights[row] - up(s.height)) / 2)) /
                units,
            }
          }),
        }
      }
    }
    return best
  }
  let best = place(units)
  if (best || !fit) return best
  let low = 1,
    high = units - 1
  while (low <= high) {
    const middle = Math.floor((low + high) / 2)
    const result = place(middle)
    if (result) {
      best = result
      low = middle + 1
    } else high = middle - 1
  }
  // Reject a sub-resolution result instead of collapsing original geometry.
  if (best?.items.every((i) => Math.min(i.width, i.height) >= 0.0001)) return best
}
