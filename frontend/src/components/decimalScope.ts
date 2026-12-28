import { createContext, useCallback, useState } from 'react'

type Report = (input: HTMLInputElement) => () => void

// Studio's inspector operates outside a form. Track errors across the active
// layer or object and remove each one automatically when its field unmounts.
export const DecimalScope = createContext<Report | undefined>(undefined)
export function useDecimalErrors() {
  const [errors, set] = useState<HTMLInputElement[]>([])
  const report = useCallback((input: HTMLInputElement) => {
    set((prior) => [...prior, input])
    return () => set((prior) => prior.filter((entry) => entry !== input))
  }, [])
  return { report, invalid: !!errors.length, focus: () => errors[0]?.focus() }
}
