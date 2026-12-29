import { describe, expect, it } from 'vitest'
import jsQR from 'jsqr'
import { accessLinks, type AccessInfo } from '../src/features/accessLinks'
import { qrMatrix, qrRuns } from '../src/utils/qr'

const first = 'http://192.168.10.31:8787/'
const second = 'http://172.31.0.5/'
const local = 'http://127.0.0.1:8787'
const hostname = 'http://openlaserpi.local:8787'
const lan: AccessInfo = { mode: 'lan', managed: true, filtered: false, addresses: [first, second] }

describe('local sign-in addresses', () => {
  it('starts on the active verified address and never copies a route or query', () => {
    expect(accessLinks({ ...lan, addresses: [first, second, first] }, second)).toEqual([
      second,
      first,
    ])
    expect(accessLinks(lan, local)).toEqual([first, second])
    expect(accessLinks(lan, hostname)).toEqual([first, second, hostname + '/'])
    expect(accessLinks(lan, 'http://openlaserpi.local:9000')).toEqual([first, second])
    expect(accessLinks(lan, 'https://10.2.3.4/?token=do-not-share')).toEqual([first, second])
  })
  it.each(['loopback', 'unknown'] as const)('shows no links for %s', (mode) => {
    expect(accessLinks({ ...lan, mode }, first)).toEqual([])
  })
  it.each(['proxy', 'container'] as const)('uses only the private current URL for %s', (mode) => {
    expect(accessLinks({ ...lan, mode }, 'https://10.0.0.1')).toEqual(['https://10.0.0.1/'])
    expect(accessLinks({ ...lan, mode }, local)).toEqual([])
  })
  it.each([
    'https://example.com',
    'http://192.168.5.6/foo',
    first + '?key=secret',
    first + '#key',
    'http://user:pass@10.1.1.1',
    'http://172.32.0.1',
    'http://172.15.0.1',
    'http://192.168.010.99',
    'http://10.1.2.3:0',
    'http://10.1.2.3:650000',
    'http://127.0.0.1',
    'http://192.168.256.4',
    'https://100.64.1.2',
    'http://[::1]',
    'javascript:alert(1)',
    'http://openlaserpi.local.invalid/',
  ])('ignores %s', (value) => {
    const data = { ...lan, addresses: [value] }
    expect(accessLinks(data, value)).toEqual([])
    expect(accessLinks({ ...data, mode: 'proxy' }, value)).toEqual([])
  })
})

describe('offline QR code generator', () => {
  it.each([first, second, hostname + '/', 'Frühstück ☕ – 測試', 'ab'.repeat(60)])(
    'decodes the rendered runs including the blank margin for %s',
    (text) => {
      const matrix = qrMatrix(text)
      const size = matrix.length
      const scale = 5
      const side = scale * size
      const pixels = new Uint8ClampedArray(side * side * 4).fill(255)
      for (const { x, y, width } of qrRuns(matrix)) {
        expect(Math.min(x, y, size - x - width, size - y - 1)).toBeGreaterThanOrEqual(4)
        for (let j = y * scale; j < (y + 1) * scale; j++) {
          for (let i = x * scale; i < (x + width) * scale; i++) {
            const offset = (j * side + i) * 4
            pixels.fill(0, offset, offset + 3)
          }
        }
      }
      expect(jsQR(pixels, side, side)?.data).toEqual(text)
    },
  )
  it('limits input by byte count before encoding', () => {
    expect(() => qrMatrix('')).toThrow('qrLength')
    expect(() => qrMatrix('🧰'.repeat(31))).toThrow('qrLength')
  })
})
