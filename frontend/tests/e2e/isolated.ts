import { test as base, expect } from '@playwright/test'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { createInterface } from 'node:readline'

type Input = (
  signal:
    | 'approve'
    | 'settings-conflict'
    | 'radio-conflict'
    | 'locked-controller'
    | 'gpio-enable'
    | 'gpio-press'
    | 'key-lost'
    | 'key-denied'
    | 'key-ready'
    | 'hide-key'
    | 'show-key'
    | 'hide-port'
    | 'show-port'
    | 'approve-bad-query'
    | 'confirm'
    | 'release'
    | 'spindle'
    | 'drop'
    | 'stop',
) => void
export const test = base.extend<{
  serialRig: boolean | 'comma' | 'activity' | 'axes' | 'settings' | 'rejected'
  usbRig: boolean
  rig: { address: string; signal: Input }
}>({
  serialRig: [false, { option: true }],
  usbRig: [false, { option: true }],
  baseURL: async ({ rig }, provide) => provide(rig.address),
  rig: async ({ serialRig, usbRig }, provide) => {
    const server = spawn(
      'python',
      [
        '../scripts/browser_server.py',
        ...(serialRig === 'comma'
          ? ['--legacy-serial-fixture']
          : typeof serialRig === 'string'
            ? ['--' + serialRig + '-serial-fixture']
            : serialRig
              ? ['--serial-fixture']
              : usbRig
                ? ['--usb-fixture']
                : []),
      ],
      {
        stdio: ['pipe', 'pipe', 'inherit'],
      },
    )
    const output = createInterface({ input: server.stdout })
    const exited = once(server, 'exit')
    try {
      const address = await Promise.race([
        once(output, 'line').then(([line]) => String(line)),
        exited.then(() => {
          throw new Error('Temporary server exited during startup')
        }),
      ])
      expect(address).toMatch(/^http:\/\/127\.0\.0\.1:\d+$/)
      await provide({
        address,
        signal: (name) => {
          expect(usbRig).toBe(true)
          server.stdin.write(name + '\n')
        },
      })
    } finally {
      output.close()
      server.stdin.end()
      const [code] = await exited
      expect(code).toBe(0)
    }
  },
})
export { expect }
