import type { AccuracyCellValue, AccuracyReasonCode } from './contract'

export type CanonicalValue =
  | { kind: 'blank'; display: '' }
  | { kind: 'dash'; display: '-' }
  | { kind: 'na'; display: 'N/A' }
  | { kind: 'flag'; value: string; display: string }
  | { kind: 'number'; value: number; unit: string; display: string }
  | { kind: 'date'; value: string; display: string }
  | { kind: 'ambiguous-date'; display: string }
  | { kind: 'text'; value: string; display: string }

export type CanonicalComparison = {
  classification: 'CORRECT' | 'DEFECT' | 'UNSCORABLE'
  reasonCode: AccuracyReasonCode
}

function normalizedText(value: string) {
  return value.normalize('NFKC').trim().replace(/\s+/gu, ' ')
}

function isValidCalendarDate(year: number, month: number, day: number) {
  const date = new Date(Date.UTC(year, month - 1, day))
  return date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day
}

function isoDate(year: number, month: number, day: number) {
  return `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`
}

function parseSafeDate(text: string): CanonicalValue | null {
  const iso = /^(\d{4})[-/](\d{1,2})[-/](\d{1,2})$/.exec(text)
  if (iso) {
    const year = Number(iso[1]); const month = Number(iso[2]); const day = Number(iso[3])
    return isValidCalendarDate(year, month, day) ? { kind: 'date', value: isoDate(year, month, day), display: text } : null
  }
  const numeric = /^(\d{1,2})[-/](\d{1,2})[-/](\d{4})$/.exec(text)
  if (numeric) {
    const first = Number(numeric[1]); const second = Number(numeric[2]); const year = Number(numeric[3])
    if (first <= 12 && second <= 12 && first !== second) return { kind: 'ambiguous-date', display: text }
    const month = first > 12 ? second : first
    const day = first > 12 ? first : second
    return isValidCalendarDate(year, month, day) ? { kind: 'date', value: isoDate(year, month, day), display: text } : null
  }
  const named = /^(\d{1,2})\s+([A-Za-z]{3,9})\s+(\d{4})$/.exec(text) ?? /^([A-Za-z]{3,9})\s+(\d{1,2}),?\s+(\d{4})$/.exec(text)
  if (!named) return null
  const monthNames = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december']
  const nameFirst = /^[A-Za-z]/.test(named[1])
  const monthText = (nameFirst ? named[1] : named[2]).toLowerCase()
  const month = monthNames.findIndex((item) => item.startsWith(monthText.slice(0, 3))) + 1
  const day = Number(nameFirst ? named[2] : named[1]); const year = Number(named[3])
  return month > 0 && isValidCalendarDate(year, month, day) ? { kind: 'date', value: isoDate(year, month, day), display: text } : null
}

function parseNumber(text: string): CanonicalValue | null {
  const prefix = /^(USD|EUR|GBP|INR|AUD|CAD|JPY|\$|€|£|₹)\s*([+-]?(?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d+)?)$/iu.exec(text)
  const suffix = /^([+-]?(?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d+)?)\s*([\p{L}%]{1,16})?$/u.exec(text)
  const match = prefix ?? suffix
  if (!match) return null
  const numericText = prefix ? match[2] : match[1]
  const rawUnit = prefix ? match[1] : (match[2] ?? '')
  const unitAliases: Record<string, string> = { '$': 'USD', '€': 'EUR', '£': 'GBP', '₹': 'INR' }
  const value = Number(numericText.replaceAll(',', ''))
  if (!Number.isFinite(value)) return null
  return { kind: 'number', value: Object.is(value, -0) ? 0 : value, unit: unitAliases[rawUnit] ?? rawUnit.toUpperCase(), display: text }
}

export function canonicalizeAccuracyValue(value: AccuracyCellValue): CanonicalValue {
  if (value === null || value === undefined) return { kind: 'blank', display: '' }
  if (value instanceof Date && !Number.isNaN(value.getTime())) {
    const date = isoDate(value.getFullYear(), value.getMonth() + 1, value.getDate())
    return { kind: 'date', value: date, display: date }
  }
  if (typeof value === 'number') return { kind: 'number', value: Object.is(value, -0) ? 0 : value, unit: '', display: String(value) }
  if (typeof value === 'boolean') {
    const display = value ? 'Yes' : 'No'
    return { kind: 'text', value: display.toLowerCase(), display }
  }
  const text = normalizedText(String(value))
  if (!text) return { kind: 'blank', display: '' }
  if (text === '-') return { kind: 'dash', display: '-' }
  if (/^(?:n\/?a|not applicable)$/iu.test(text)) return { kind: 'na', display: 'N/A' }
  if (/^flagged\s*:/iu.test(text)) return { kind: 'flag', value: text.toLocaleLowerCase('en-US'), display: text }
  const date = parseSafeDate(text)
  if (date) return date
  const number = parseNumber(text)
  if (number) return number
  return { kind: 'text', value: text.toLocaleLowerCase('en-US'), display: text }
}

export function compareAccuracyValues(primary: AccuracyCellValue, qa: AccuracyCellValue): CanonicalComparison {
  const left = canonicalizeAccuracyValue(primary); const right = canonicalizeAccuracyValue(qa)
  if (right.kind === 'blank') return { classification: 'UNSCORABLE', reasonCode: 'QA_MISSING_VALUE' }
  if (left.kind === 'blank') return { classification: 'DEFECT', reasonCode: 'PRIMARY_MISSING_VALUE' }
  if (left.kind === 'ambiguous-date' || right.kind === 'ambiguous-date') return { classification: 'UNSCORABLE', reasonCode: 'AMBIGUOUS_DATE' }
  if (left.kind !== right.kind) return { classification: 'DEFECT', reasonCode: 'VALUE_CHANGED' }
  let matches = false
  switch (left.kind) {
    case 'dash': case 'na': matches = true; break
    case 'flag': case 'date': case 'text': matches = left.value === (right as typeof left).value; break
    case 'number': { const numericRight = right as typeof left; matches = left.value === numericRight.value && left.unit === numericRight.unit; break }
  }
  return matches ? { classification: 'CORRECT', reasonCode: 'MATCH' } : { classification: 'DEFECT', reasonCode: 'VALUE_CHANGED' }
}

export function canonicalValuesEqual(left: AccuracyCellValue, right: AccuracyCellValue) {
  return compareAccuracyValues(left, right).classification === 'CORRECT'
}

export function formatAccuracy(value: number | null) {
  return value === null ? 'Unavailable' : `${value.toFixed(5)}%`
}

export function displayAccuracyValue(value: AccuracyCellValue) {
  if (value === null || value === undefined) return 'Blank'
  if (value instanceof Date) return canonicalizeAccuracyValue(value).display
  return String(value)
}
