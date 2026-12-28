import { describe, expect, it } from 'vitest'
import { translations, translator } from '../src/locales'

describe('translation catalogs', () => {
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
