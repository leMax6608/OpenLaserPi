import { measurements } from '../utils/format'
import { createContext, useContext, useMemo } from 'react'
import type { Language, Theme } from '../api/types'
import { ApiError } from '../api/http'

const files = import.meta.glob<Record<string, string>>('./*/*.json', {
  import: 'default',
  eager: true,
})
export const translations: Record<string, Record<string, string>> = {}
for (const [path, table] of Object.entries(files)) {
  const locale = path.split('/')[1]
  Object.assign((translations[locale] ??= {}), table)
}
export type Translate = (key: string, args?: Record<string, string | number>) => string
export function translator(lang: string): Translate {
  return (key, args = {}) => {
    const text =
      translations[lang]?.[key] ??
      translations.en[key] ??
      translations[lang]?.['error.internal'] ??
      translations.en['error.internal']
    return text.replace(/\{(\w+)\}/g, (_, name) => String(args[name] ?? ''))
  }
}
export function describe(error: unknown, t: Translate) {
  if (error instanceof ApiError)
    return (error.line ? t('line', { line: error.line }) + ' · ' : '') + t('error.' + error.code)
  return t('error.internal')
}
export interface Locale {
  language: Language
  theme: Theme
  t: Translate
  setLanguage: (l: Language) => void
  setTheme: (m: Theme) => void
}
export const LocaleContext = createContext<Locale>({
  language: 'en',
  theme: 'system',
  t: translator('en'),
  setLanguage: () => {},
  setTheme: () => {},
})
export const useLang = () => {
  const locale = useContext(LocaleContext)
  const display = useMemo(() => measurements(locale.language), [locale.language])
  return { ...locale, ...display }
}
