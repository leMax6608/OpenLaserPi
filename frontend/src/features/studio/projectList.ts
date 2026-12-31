import { searchKey } from '../../utils/search'
import type { Machine } from '../../api/types'
import type { Summary } from './model'
import { fitsSummary } from './target'

export const pageSize = 12

export function copiedName(name: string, rows: Pick<Summary, 'name'>[]) {
  const taken = new Set(
    [name, ...rows.map((row) => row.name)].map((value) => searchKey(value.trim())),
  )
  const stem = name.trim().replace(/ \((?:[2-9]|[1-9]\d+)\)$/, '')
  for (let n = 2; ; n++) {
    const ending = ' (' + n + ')'
    const candidate =
      Array.from(stem)
        .slice(0, 96 - ending.length)
        .join('')
        .trimEnd() + ending
    if (!taken.has(searchKey(candidate))) return candidate
  }
}

export function projectPage(
  rows: Summary[],
  machine: Machine,
  language: string,
  search: string,
  compatible: boolean,
  alphabetic: boolean,
  requested: number,
  tag = '',
) {
  const query = searchKey(search.trim())
  const matching = rows.filter(
    (row) =>
      (!tag || row.tags?.some((value) => searchKey(value) === searchKey(tag))) &&
      (searchKey(row.name).includes(query) ||
        row.tags?.some((value) => searchKey(value).includes(query))) &&
      (!compatible || fitsSummary(row, machine)),
  )
  if (alphabetic) {
    const collator = new Intl.Collator(language, { numeric: true, sensitivity: 'base' })
    matching.sort((a, b) => collator.compare(a.name, b.name))
  }
  matching.sort((a, b) => Number(!!b.pinned) - Number(!!a.pinned))
  const pages = Math.ceil(matching.length / pageSize)
  const page = Math.max(0, Math.min(pages - 1, requested))
  const items = matching.slice(page * pageSize, (page + 1) * pageSize)
  return { page, pages, items, total: matching.length }
}
