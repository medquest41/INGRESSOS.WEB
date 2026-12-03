import assert from 'node:assert/strict'
import test from 'node:test'
import { createMetaCapiHandler, readMetaCapiConfig } from '../server/meta-capi.mjs'

const ownerId = '83c24037-515c-43f2-9281-2f2065fff07a'
const orderId = 'ca9a6be6-11be-42a1-9ca2-7b1005749612'
const ticketId = '676af346-764f-48ff-8c80-f433489c622c'
const origin = 'https://ingressos.test'
const now = Date.parse('2026-12-02T15:00:00Z')
const env = {
  SUPABASE_URL: 'https://database.test',
  SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_demo',
  META_CAPI_ALLOWED_ORIGINS: origin,
  META_PIXEL_ID: '1728816955462161',
  META_CAPI_ACCESS_TOKEN: 'test-private-token'
}
const payment = {
  provider: 'mercadopago', provider_id: '20201203', status: 'approved', amount_cents: 5432, currency: 'BRL'
}
const approved = {
  id: orderId, user_id: ownerId, status: 'approved', quantity: 2, ticket_type_id: ticketId, total_cents: 5432,
  payment_id: payment.provider_id, payment_status: null, payment_review: false, source: null, sale_channel: null,
  payments: [payment], order_status_history: [{ to_status: 'approved', created_at: '2026-12-02T14:55:00Z' }]
}

function request(body = {}, options = {}) {
  const url = 'https://conversions.test' + (options.path || '/meta/conversions')
  return new Request(url, {
    method: options.method || 'POST',
    headers: {
      'Content-Type': 'application/json', Origin: origin, Authorization: 'Bearer token.test.example',
      'User-Agent': 'Example browser', ...options.headers
    },
    ...(options.method ? {} : { body: JSON.stringify({
      orderId, marketingConsent: true, fbp: 'fb.1.1764691379000.8392393', fbc: 'fb.1.1764691379000.click-1', ...body
    }) })
  })
}

function stub({ order = approved, authStatus = 200, graphStatus = 200, eventsReceived = 1 } = {}) {
  const calls = []
  const config = readMetaCapiConfig(env)
  const handle = createMetaCapiHandler(config, async (url, options) => {
    calls.push({ url, options })
    if (url.pathname === '/auth/v1/user') return Response.json({ id: ownerId }, { status: authStatus })
    if (url.pathname === '/rest/v1/orders') return Response.json(order ? [order] : [])
    if (url.hostname === 'graph.facebook.com') return Response.json({ events_received: eventsReceived }, { status: graphStatus })
    throw new Error('unexpected request')
  }, () => now)
  return { handle, calls }
}

test('only the consented buyer’s verified payment data reaches Meta on the Purchase event', async () => {
  const { handle, calls } = stub()
  const result = await handle(request({
    value: 1, currency: 'USD', eventId: 'custom', email: 'ignore@example.test',
    cpf: 'ignore', phone: 'ignore', sourceUrl: 'https://untrusted.test/details?private=123'
  }))
  assert.equal(result.status, 200)
  assert.deepEqual(await result.json(), { sent: true, eventId: 'purchase_' + orderId })
  assert.equal(result.headers.get('Access-Control-Allow-Origin'), origin)
  assert.equal(calls.length, 3)
  assert.deepEqual(calls.slice(0, 2).map(call => call.options.headers), [
    { apikey: env.SUPABASE_PUBLISHABLE_KEY, Authorization: 'Bearer token.test.example' },
    { apikey: env.SUPABASE_PUBLISHABLE_KEY, Authorization: 'Bearer token.test.example' }
  ])
  assert.equal(calls[1].url.searchParams.get('user_id'), 'eq.' + ownerId)
  assert.equal(calls[1].url.searchParams.get('id'), 'eq.' + orderId)
  assert.equal(calls[1].url.searchParams.get('select').includes('buyer'), false)
  assert.equal(calls[2].url.href, 'https://graph.facebook.com/v23.0/' + env.META_PIXEL_ID + '/events')
  assert.equal(calls[2].options.headers.Authorization, 'Bearer ' + env.META_CAPI_ACCESS_TOKEN)
  const expected = { data: [{
    event_name: 'Purchase', event_id: 'purchase_' + orderId, event_time: Date.parse('2026-12-02T14:55:00Z') / 1000,
    action_source: 'website', event_source_url: origin + '/ingressos',
    user_data: { fbp: 'fb.1.1764691379000.8392393', fbc: 'fb.1.1764691379000.click-1', client_user_agent: 'Example browser' },
    custom_data: {
      order_id: orderId, currency: 'BRL', value: 54.32, content_ids: [ticketId], content_type: 'product', num_items: 2
    }
  }] }
  assert.deepEqual(JSON.parse(calls[2].options.body), expected)
  await handle(request())
  assert.deepEqual(JSON.parse(calls[5].options.body), expected)
})

test('rejects invalid configuration, cross-origin calls, missing consent, invalid auth and unmatched cookies', async () => {
  assert.throws(() => readMetaCapiConfig({ ...env, SUPABASE_PUBLISHABLE_KEY: 'sb_secret_example' }), /chave pública/)
  assert.throws(() => readMetaCapiConfig({ ...env, META_CAPI_ALLOWED_ORIGINS: origin + '/extra' }), /origens HTTPS/)
  const { handle, calls } = stub()
  const outsider = await handle(request({}, { headers: { Origin: 'https://untrusted.test' } }))
  assert.equal(outsider.status, 403)
  assert.equal(outsider.headers.get('Access-Control-Allow-Origin'), null)
  const preflight = await handle(request({}, { method: 'OPTIONS' }))
  assert.equal(preflight.status, 204)
  assert.equal(preflight.headers.get('Access-Control-Allow-Origin'), origin)
  assert.equal((await handle(request({}, { headers: { Authorization: '' } }))).status, 401)
  assert.deepEqual(await (await handle(request({ marketingConsent: false }))).json(), { sent: false })
  assert.deepEqual(await (await handle(request({ fbp: 'bad', fbc: 'bad' }))).json(), { sent: false })
  assert.equal((await handle(request({ fbp: 'a'.repeat(2300) }))).status, 400)
  assert.equal(calls.length, 0)

  const expiredSession = stub({ authStatus: 401 })
  assert.equal((await expiredSession.handle(request())).status, 401)
  assert.equal(expiredSession.calls.length, 1)
})

test('skips other users’ orders, pending and reviewed payments, and purchases without verified settlement', async () => {
  for (const order of [
    null, { ...approved, user_id: ticketId }, { ...approved, status: 'pending' }, { ...approved, payment_review: true },
    { ...approved, payment_status: 'refunded' }, { ...approved, payment_status: 'charged_back' },
    { ...approved, payment_method: 'local_cash' }, { ...approved, sale_channel: 'local' }, { ...approved, total_cents: 0 },
    { ...approved, payment_id: 'checkout:pending' }, { ...approved, payments: [] },
    { ...approved, payments: [{ ...payment, provider: 'test' }] },
    { ...approved, payments: [{ ...payment, status: 'refunded' }] },
    { ...approved, payments: [{ ...payment, provider_id: '111' }] },
    { ...approved, payments: [{ ...payment, amount_cents: 111 }] },
    { ...approved, order_status_history: [{ to_status: 'approved', created_at: '2026-11-30T15:00:00Z' }] },
    { ...approved, order_status_history: [] }
  ]) {
    const { handle, calls } = stub({ order })
    assert.deepEqual(await (await handle(request())).json(), { sent: false })
    assert.equal(calls.length, 2)
  }
})

test('Meta errors remain retryable and reveal no provider response', async () => {
  for (const config of [{ graphStatus: 403 }, { eventsReceived: 0 }]) {
    const { handle, calls } = stub(config)
    const result = await handle(request())
    assert.equal(result.status, 502)
    assert.deepEqual(await result.json(), { error: 'delivery_unavailable' })
    assert.equal(calls.length, 3)
  }
})
