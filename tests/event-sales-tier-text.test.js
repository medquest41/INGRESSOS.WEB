import assert from 'node:assert/strict'
import { test } from 'node:test'
import { formatCommissionTierText, parseCommissionTierText, validateEventSalesTiers } from '../src/utils/eventSalesTiers.js'

test('commission tiers can be pasted from text or copied spreadsheet rows with decimal percentages', () => {
  const rows = parseCommissionTierText('10\t12,50%\r\n\r\n20; 15%\r\n50 ingressos = 20.75%')
  assert.deepEqual(validateEventSalesTiers(rows, 1000), [
    { units: 10, rateBps: 1250 }, { units: 20, rateBps: 1500 }, { units: 50, rateBps: 2075 },
  ])
  assert.deepEqual(parseCommissionTierText(formatCommissionTierText(rows)), rows)
})

test('next-event goal text preserves names and point bonuses', () => {
  const rows = [
    { units: '15', rate: '2', label: 'Nível Prata' },
    { units: '30', rate: '3,75' },
    { units: '50', rate: '5', label: 'Ouro; 50 ingressos' },
  ]
  assert.deepEqual(parseCommissionTierText(formatCommissionTierText(rows, 'goals'), 'goals'), rows)
  assert.deepEqual(parseCommissionTierText('0; 0%\n7; 1%', 'tiers'), [
    { units: '0', rate: '0' }, { units: '7', rate: '1' },
  ])
})

test('invalid pasted rows are rejected even when surrounded by valid rows', () => {
  assert.throws(() => parseCommissionTierText('10; 15%\n\n20; sete\n30; 25%'), /linha 3/)
  assert.throws(() => parseCommissionTierText('10; 15%; Nome'), /linha 1/)
  assert.throws(() => validateEventSalesTiers(parseCommissionTierText('10; 15%\n10; 25%'), 1000), /faixa 2/)
})
