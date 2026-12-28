import type { Design, Shape } from './model'
import { newRecipe } from './model'
import type { StudioReport } from './Review'
import type { Translate } from '../../locales'

export type PatternResult = { project: Design; preview: StudioReport }
export const columnName = (column: number) => String.fromCharCode(65 + column)
export const cellId = (index: number, width: number) =>
  columnName(index % width) + (1 + Math.floor(index / width))
export function cellRecipe(shape: Shape, id: string, project: Design, t: Translate, revision = 1) {
  const draft = newRecipe(shape.override!, project.machineId, revision)
  draft.name = (project.name.slice(0, 86) + ' · ' + id).trim()
  draft.source = t('patternSource') + ' · ' + project.name + ' · ' + id
  return draft
}

export function cellValues(project: Design, columns: number) {
  // CSV is intentionally restricted to server-calculated numbers and enum values.
  const values = project.objects.map((object, i) => {
    const p = object.override!
    return [
      cellId(i, columns),
      object.x,
      object.y,
      object.width,
      object.height,
      p.operation,
      p.speed,
      p.unit,
      p.power,
      p.passes,
      Number(p.air),
      p.direction,
      p.operation === 'fill' ? p.interval : '',
    ].join(',')
  })
  return [
    'cell,x_mm,y_mm,width_mm,height_mm,operation,speed,unit,power_percent,passes,air,direction,interval_mm',
    ...values,
    '',
  ].join('\r\n')
}

export function moveCell(key: string, index: number, columns: number, count: number) {
  const column = index % columns
  if (key === 'ArrowUp') return index + columns < count ? index + columns : index
  if (key === 'ArrowDown') return index >= columns ? index - columns : index
  if (key === 'ArrowLeft') return column > 0 ? index - 1 : index
  if (key === 'ArrowRight') return column + 1 < columns ? index + 1 : index
  if (key === 'Home') return index - column
  if (key === 'End') return index - column + columns - 1
  return null
}
