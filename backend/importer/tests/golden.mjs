// Expands the hand-written plan: @n and #n, columns and rows.
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { GOLDEN } from './support.mjs'

const KEYS = [['B1', 0], ['B1', 1], ['B2', 0]].map(([block, position]) => JSON.stringify(['gold-1', '2031-2032', 'GW10', block, position]))

function expand(value) {
  if (Array.isArray(value)) return value.map(expand)
  if (value !== null && typeof value === 'object') return Object.fromEntries(Object.entries(value).map(([key, entry]) => [key, expand(entry)]))
  if (typeof value !== 'string') return value
  if (/^@\d+$/.test(value)) return `00000000-0000-4000-8000-${value.slice(1).padStart(12, '0')}`
  return /^#\d$/.test(value) ? KEYS[value[1]] : value
}

export function expectedPlan() {
  const { tables } = JSON.parse(readFileSync(join(GOLDEN, 'expected-plan.json'), 'utf8'))
  return Object.fromEntries(Object.entries(tables).map(([name, { columns, rows }]) =>
    [name, rows.map(row => Object.fromEntries(columns.map((column, index) => [column, expand(row[index])])))]))
}
