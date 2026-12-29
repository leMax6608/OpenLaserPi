// Search and duplicate-name comparisons only. Preserve the exact source
// name, file contents and paths when reading or writing a record.
export function searchKey(text: string) {
  return text.toLowerCase().normalize('NFC').replaceAll('ß', 'ss')
}
