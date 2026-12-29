import { describe, expect, it } from 'vitest'
import { translations, translator } from '../src/locales'

describe('translation catalogs', () => {
  it('does not shadow another feature’s instructions with a duplicate key', () => {
    const files = import.meta.glob<Record<string, string>>('../src/locales/*/*.json', {
      eager: true,
      import: 'default',
    })
    const owners = new Map<string, string>()
    for (const [path, messages] of Object.entries(files)) {
      for (const key of Object.keys(messages)) {
        const name = path.split('/').at(-2) + '/' + key
        const previous = owners.get(name)
        if (previous) throw new Error(name + ' occurs in ' + previous + ' and ' + path)
        owners.set(name, path)
      }
    }
    expect(owners.size).toBeGreaterThan(0)
  })
  it('has a German entry and matching placeholders for every English message', () => {
    const keys = Object.keys(translations.en)
    expect(Object.keys(translations.de).sort()).toEqual(keys.sort())
    for (const key of keys) {
      const placeholders = (text: string) => text.match(/\{\w+\}/g)?.sort() ?? []
      expect(translations.de[key].trim(), key).not.toBe('')
      expect(placeholders(translations.en[key]), key).toEqual(placeholders(translations.de[key]))
    }
  })
  it('falls back to English and interpolates variables', () => {
    expect(translator('fr')('language')).toBe('Language')
    expect(translator('de')('step', { step: 2, total: 5 })).toBe('Schritt 2 von 5')
  })
})
