import { test as base, expect } from '@playwright/test'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { createInterface } from 'node:readline'

export const test = base.extend<{ serialRig: boolean }>({
  serialRig: [false, { option: true }],
  baseURL: async ({ serialRig }, provide) => {
    const server = spawn(
      'python',
      ['../scripts/browser_server.py', ...(serialRig ? ['--serial-fixture'] : [])],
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
      await provide(address)
    } finally {
      output.close()
      server.stdin.end()
      const [code] = await exited
      expect(code).toBe(0)
    }
  },
})
export { expect }
