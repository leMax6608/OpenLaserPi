import { test, expect } from 'vitest'
import { mapTable, readTable } from '../src/features/studio/signTable'
function map(text: string) {
  const table = readTable(text)
  if (typeof table === 'string') throw Error(table)
  const mapped = mapTable(table, table.columns)
  if (typeof mapped === 'string') throw Error(mapped)
  return mapped
}
test('handles a BOM, escaped quotes, separators and padded identifiers as text', () => {
  const rows = map('\uFEFFQR;Name;Nummer\r\nA;"Last; ""First""";007\r\n')
  expect(rows[0].errors).toEqual([])
  expect(rows[0].code?.text).toBe('A')
  expect(rows[0].label).toBe('Last; "First" · 007')
  expect(map('Name\tNumber\nLena\t00')[0].label).toBe('Lena · 00')
  expect(map('Name,number\n=1+1,123')[0].label).toBe('=1+1 · 123')
})
test('keeps faulty lines and rejects malformed, ambiguous or oversized inputs', () => {
  const rows = map('Name,nr,QR\nAda,1,\n,"2",a\nNa,,' + 'ü'.repeat(61) + '\n"Bob,3,b')
  expect(rows.map((r) => r.line)).toEqual([2, 3, 4, 5])
  expect(rows[0].errors).toContain('qrEmpty')
  expect(rows[1].errors).toContain('csvMissingName')
  expect(rows[2].errors).toEqual(['csvMissingSerial', 'qrLength'])
  expect(rows[3].errors).toContain('csvCells')
  expect(map('Name\n' + 'a'.repeat(121))[0].errors).toContain('csvOverflow')
  expect(readTable('a,A\nb,c')).toBe('csvHeader')
  expect(readTable('a\n' + 'b\n'.repeat(13))).toBe('csvCount')
  expect(readTable('a\n' + 'ü'.repeat(20000))).toBe('csvLarge')
})
