export const requiredLines = ['protection', 'enable', 'isolated', 'armed', 'confirm'] as const
export type Signal = (typeof requiredLines)[number] | 'datum'
export type Wiring = { chip: string; label: string } & Record<Signal, string>

export const emptyWiring: Wiring = {
  chip: '',
  label: '',
  protection: '',
  enable: '',
  isolated: '',
  armed: '',
  confirm: '',
  datum: '',
}

export function offsets(form: Wiring, fixture: boolean) {
  const lines: Signal[] = fixture ? [...requiredLines, 'datum'] : [...requiredLines]
  const errors: Partial<Record<keyof Wiring, string>> = {}
  if (!/^gpiochip\d{1,3}$/.test(form.chip)) errors.chip = 'usbChipInvalid'
  if (!/^[ -~]{1,31}$/.test(form.label) || !form.label.trim()) errors.label = 'usbLabelInvalid'
  const used = new Map<number, Signal>()
  const values: Partial<Record<Signal, number>> = {}
  for (const key of lines) {
    const value = Number(form[key])
    if (!/^\d{1,4}$/.test(form[key]) || value > 1023) {
      errors[key] = 'usbPinBounds'
      continue
    }
    const earlier = used.get(value)
    if (earlier) errors[earlier] = errors[key] = 'usbPinDuplicate'
    used.set(value, key)
    values[key] = value
  }
  return {
    lines,
    errors,
    values: Object.keys(errors).length ? null : { chip: form.chip, label: form.label, ...values },
  }
}
