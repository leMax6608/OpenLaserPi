import { describe, it, expect } from 'vitest'
import { emptyWiring, offsets } from '../src/features/usb/pinForm'

describe('Local feedback entry', () => {
  const rig = {
    chip: 'gpiochip2',
    label: 'Test only',
    protection: '0',
    enable: '1',
    isolated: '2',
    armed: '3',
    confirm: '4',
    datum: '5',
  }
  it('distinguishes blank entries, port zero and a fixed datum', () => {
    expect(offsets(emptyWiring, false).values).toBeNull()
    expect(offsets({ ...rig, protection: '' }, false).values).toBeNull()
    expect(offsets(rig, false).values).toEqual({
      chip: 'gpiochip2',
      label: 'Test only',
      protection: 0,
      enable: 1,
      isolated: 2,
      armed: 3,
      confirm: 4,
    })
    expect(offsets({ ...rig, datum: '' }, true).values).toBeNull()
    expect(offsets(rig, true).values?.datum).toBe(5)
  })
  it('highlights every conflicting assignment without coercion', () => {
    const result = offsets({ ...rig, armed: '001', isolated: '01' }, false)
    expect(result.values).toBeNull()
    expect(result.errors).toEqual({
      armed: 'usbPinDuplicate',
      isolated: 'usbPinDuplicate',
      enable: 'usbPinDuplicate',
    })
    for (const invalid of ['1024', '1e2', '-1', '1.2', ' ', '0x8'])
      expect(offsets({ ...rig, enable: invalid }, false).values).toBeNull()
    expect(offsets({ ...rig, enable: '1023' }, false).values?.enable).toBe(1023)
  })
  it('requires a bounded chip identifier and the exact device label', () => {
    for (const chip of ['GPIOchip1', '/dev/gpiochip1', 'gpiochip1000', ''])
      expect(offsets({ ...rig, chip }, true).values).toBeNull()
    for (const label of ['x'.repeat(32), '\t', '\n', ' '])
      expect(offsets({ ...rig, label }, true).values).toBeNull()
  })
})
