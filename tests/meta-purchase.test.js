import assert from 'node:assert/strict'
import test from 'node:test'
import { metaPurchasePayload } from '../src/services/metaPurchase.js'

const orderId = '75c9147e-4aff-4336-9810-2f5c58d95abc'
const ticketId = 'dfdc97c9-c6c3-4671-8ff6-5c97c6d73e83'
const buyerId = '036e9cda-d682-4b08-9dd8-552f8456723b'
const now = Date.parse('2026-12-03T12:00:00.000Z')
const started = now - 5 * 60 * 1000
const order = {
  id: orderId, userId: buyerId, verifiedOnlinePayment: true, total: 389, ticketId, quantity: 1,
  buyer: { email: 'buyer@example.test', name: 'Ignored test buyer' },
  orderHistory: [{ to_status: 'approved', created_at: '2026-12-03T11:58:00.000Z' }],
}

test('Meta Purchase uses BRL, recorded charge and the expected order only', () => {
  assert.deepEqual(metaPurchasePayload(order, buyerId, started, now), {
    order_id: orderId, currency: 'BRL', value: 389, content_type: 'product', content_ids: [ticketId], num_items: 1,
  })
  assert.equal(metaPurchasePayload(order, 'other-account', started, now), null)
  assert.equal(metaPurchasePayload({ ...order, verifiedOnlinePayment: false }, buyerId, started, now), null)
})

test('Meta Purchase excludes old or unverified order histories', () => {
  assert.equal(metaPurchasePayload(order, buyerId, now, now), null)
  assert.equal(metaPurchasePayload({ ...order, orderHistory: [] }, buyerId, started, now), null)
  assert.equal(metaPurchasePayload(order, buyerId, started, now + 86400000), null)
  assert.equal(metaPurchasePayload(order, buyerId, Number.NaN, now), null)
})
