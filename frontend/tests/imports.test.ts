import { readFileSync, readdirSync } from 'node:fs'
import { dirname, join, relative, resolve } from 'node:path'
import { preProcessFile } from 'typescript'
import { expect, it } from 'vitest'

// Catch Linux-only failures before publishing from a case-insensitive volume.
// TypeScript can accept missing side-effect imports such as component CSS.
it('resolves local source imports with exact paths on Linux', () => {
  const sources = resolve('src')
  const files = readdirSync(sources, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => join(entry.parentPath, entry.name))
  const names = new Set(files)
  const missing: string[] = []
  for (const path of files) {
    if (!/\.tsx?$/.test(path)) continue
    const code = readFileSync(path, 'utf8')
    for (const { fileName } of preProcessFile(code, true, true).importedFiles) {
      if (!fileName.startsWith('.')) continue
      const base = resolve(dirname(path), fileName.split('?')[0])
      const options = [
        base,
        ...['.ts', '.tsx', '.js', '.json'].flatMap((ext) => [
          base + ext,
          join(base, 'index' + ext),
        ]),
      ]
      if (!options.some((name) => names.has(name)))
        missing.push(relative(sources, path) + ' → ' + fileName)
    }
  }
  expect(missing).toEqual([])
})
