import { expect, test } from 'vitest'
import { translations } from '../src/locales'

// Keep ordinary ellipses and parent directory references intact.
const doubled = /(?:^|[^.])\.\.(?![./\\])|([!?,:;])\1/u

test('sentences do not contain accidental duplicate punctuation', () => {
  for (const [locale, table] of Object.entries(translations)) {
    for (const [key, value] of Object.entries(table)) {
      expect(value, locale + '.' + key).not.toMatch(doubled)
    }
  }
})

test('punctuation checks distinguish mistakes from ellipses and paths', () => {
  for (const example of ['starten..', 'directly.. Next', 'Bereit!!', 'Why??', 'A,, B'])
    expect(example).toMatch(doubled)
  for (const example of ['Loading...', 'Laden…', '../path', '..\\folder', '../../docs'])
    expect(example).not.toMatch(doubled)
})
