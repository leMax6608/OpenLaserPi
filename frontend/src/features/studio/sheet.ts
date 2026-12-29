import { bounds, type Design, type MaterialSheet } from './model'
import { visibleShapes } from './selection'
import { canPlace, type WorkArea } from './workArea'

const epsilon = 1e-8

export function sheetIssue(sheet: MaterialSheet, area: WorkArea) {
  const { width, height, margin } = sheet
  if (!canPlace(area)) return 'placeUnknown'
  if (
    !Number.isFinite(width + height) ||
    width <= 0 ||
    height <= 0 ||
    area.minX > epsilon ||
    area.minY > epsilon ||
    width > area.maxX + epsilon ||
    height > area.maxY + epsilon ||
    width > 5000 ||
    height > 5000
  )
    return 'error.sheetBed'
  if (!Number.isFinite(margin) || margin < 0 || margin * 2 >= Math.min(width, height))
    return 'sheetMarginError'
}

export function sheetArea({ width, height, margin }: MaterialSheet): WorkArea {
  return {
    w: width - 2 * margin,
    h: height - 2 * margin,
    minX: margin,
    minY: margin,
    maxX: width - margin,
    maxY: height - margin,
    known: true,
  }
}

export function sheetWarning(project: Design, bed: WorkArea) {
  if (!project.sheet) return
  const issue = sheetIssue(project.sheet, bed)
  if (issue) return issue
  const selected = visibleShapes(project)
  if (!selected.length) return
  const box = bounds(selected)
  const inside = sheetArea(project.sheet)
  if (
    box.minX < inside.minX - epsilon ||
    box.minY < inside.minY - epsilon ||
    box.maxX > inside.maxX + epsilon ||
    box.maxY > inside.maxY + epsilon
  )
    return 'error.sheetPaths'
}

export function sameSheet(a?: MaterialSheet | null, b?: MaterialSheet | null) {
  return a?.width === b?.width && a?.height === b?.height && a?.margin === b?.margin
}

export function withSheet(project: Design, sheet?: MaterialSheet): Design {
  if (sameSheet(project.sheet, sheet)) return project
  const result = { ...project }
  if (sheet) result.sheet = sheet
  else delete result.sheet
  return result
}
