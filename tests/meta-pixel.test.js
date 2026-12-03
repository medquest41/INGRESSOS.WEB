import test from 'node:test'
import assert from 'node:assert/strict'

const pixel = '1728816955462161'
const firstOrder = '75c9147e-4aff-4336-9810-2f5c58d95abc'
const product = 'dfdc97c9-c6c3-4671-8ff6-5c97c6d73e83'
const site = 'https://ingressos.example'
let run = 0

async function browser(t, { preference, path = '/', referrer = '', storage = new Map() } = {}) {
  const originalWindow = globalThis.window
  t.after(() => {
    if (originalWindow === undefined) delete globalThis.window
    else globalThis.window = originalWindow
  })
  if (preference !== undefined) storage.set('ingressos_cookies', JSON.stringify(preference))
  const scripts = []
  const calls = []
  const window = {
    location: { href: site + path },
    document: {
      referrer,
      createElement(tag) {
        assert.equal(tag, 'script')
        return {
          listeners: {},
          addEventListener(type, listener) { this.listeners[type] = listener },
          remove() { this.removed = true },
        }
      },
      head: { append(script) { scripts.push(script) } },
    },
    localStorage: { getItem: key => storage.get(key) ?? null, setItem: (key, value) => storage.set(key, value) },
  }
  globalThis.window = window
  const core = await import('../src/services/metaPixel.js?test=' + ++run)
  const events = () => calls.filter(([command]) => command === 'trackSingle')
  return {
    core, window, scripts, calls, storage, events,
    navigate(path) { window.location.href = site + path },
    preferences(choice) { storage.set('ingressos_cookies', JSON.stringify(choice)) },
    ready() {
      window.fbq.callMethod = (...args) => calls.push(args)
      scripts.at(-1).listeners.load()
    },
  }
}

test('loads a single opted-in Pixel, disables implicit events and drops unapproved payload fields', async t => {
  const app = await browser(t, { preference: { analytics: true }, path: '/evento/baile#ingressos' })
  const { trackMeta, readMarketingConsent } = app.core
  assert.equal(readMarketingConsent(), false)
  assert.equal(trackMeta('PageView'), false)
  assert.equal(app.scripts.length, 0)
  app.preferences({ marketing: true })
  assert.equal(trackMeta('PageView'), true)
  assert.equal(trackMeta('ViewContent', { content_ids: [product, 'nome@test.invalid'], email: 'nome@test.invalid', user_data: { cpf: '11111111111' }, value: 12, currency: 'BRL' }), true)
  assert.equal(app.scripts.length, 1)
  assert.equal(app.scripts[0].src, 'https://connect.facebook.net/en_US/fbevents.js')
  assert.equal(app.scripts[0].referrerPolicy, 'no-referrer')
  assert.equal(app.window.fbq.disablePushState, true)
  assert.equal(app.window.fbq.queue.length, 0)
  app.ready()
  assert.deepEqual(app.calls, [
    ['consent', 'grant'],
    ['set', 'autoConfig', false, pixel],
    ['init', pixel],
    ['trackSingle', pixel, 'PageView', {}, {}],
    ['trackSingle', pixel, 'ViewContent', { content_ids: [product], value: 12, currency: 'BRL' }, {}],
  ])
})

test('drops SDK work when the route changes or marketing consent is revoked', async t => {
  const app = await browser(t, { preference: { marketing: true } })
  assert.equal(app.core.trackMeta('PageView'), true)
  app.navigate('/admin')
  assert.equal(app.core.trackMeta('PageView'), false)
  app.ready()
  assert.deepEqual(app.calls, [])
  app.navigate('/eventos')
  assert.equal(app.core.trackMeta('PageView'), true)
  app.preferences({ marketing: false })
  assert.equal(app.core.syncMetaConsent(), false)
  assert.deepEqual(app.calls.at(-1), ['consent', 'revoke'])
  assert.equal(app.core.trackMeta('PageView'), false)
  app.preferences({ marketing: true })
  app.navigate('/ingresso-compartilhado?token=secret')
  assert.equal(app.core.syncMetaConsent(), true)
  assert.deepEqual(app.calls.at(-1), ['consent', 'revoke'])
  assert.equal(app.core.trackMeta('PageView'), false)
  app.navigate('/eventos')
  assert.equal(app.core.trackMeta('PageView'), true)
  assert.deepEqual(app.calls.slice(-2), [['consent', 'grant'], ['trackSingle', pixel, 'PageView', {}, {}]])
})

test('limits conversions to known public URLs and keeps sensitive referrers out of the SDK', async t => {
  const app = await browser(t, { preference: { marketing: true }, referrer: site + '/login?returnTo=%2Fadmin' })
  assert.equal(app.core.trackMeta('PageView'), false)
  app.window.document.referrer = 'https://www.facebook.com/'
  for (const path of ['/evento/baile?preview=1', '/evento/baile?email=contato%40example.net', '/login#access_token=opaque', '/ingressos', '/checkout?event=1&ticket=pista&cpf=11111111111']) {
    app.navigate(path)
    assert.equal(app.core.trackMeta('PageView'), false, path)
  }
  assert.equal(app.scripts.length, 0)
  app.navigate('/checkout?event=1&ticket=pista&q=2')
  assert.equal(app.core.trackMeta('InitiateCheckout', { value: 90, currency: 'BRL', num_items: 2 }), true)
  app.ready()
  assert.deepEqual(app.events()[0], ['trackSingle', pixel, 'InitiateCheckout', { value: 90, currency: 'BRL', num_items: 2 }, {}])
})

test('uses the server-compatible Purchase event ID and deduplicates queued and persisted conversions', async t => {
  const path = '/ingressos?payment=' + firstOrder
  const app = await browser(t, { preference: { marketing: true }, path })
  const { trackMeta, metaPurchaseId } = app.core
  const eventId = metaPurchaseId(firstOrder)
  const data = { value: 45.9, currency: 'BRL', content_ids: [product] }
  assert.equal(eventId, 'purchase_' + firstOrder)
  assert.equal(metaPurchaseId('test@example.invalid'), undefined)
  assert.equal(trackMeta('Purchase', { ...data, order_id: product }, eventId), false)
  assert.equal(trackMeta('Purchase', { ...data, value: 0 }, eventId), false)
  assert.equal(trackMeta('PageView'), false)
  assert.equal(trackMeta('Purchase', data, eventId), true)
  assert.equal(trackMeta('Purchase', data, eventId), false)
  app.ready()
  assert.deepEqual(app.events(), [['trackSingle', pixel, 'Purchase', { ...data, order_id: firstOrder }, { eventID: eventId }]])
  const reloaded = await browser(t, { path, storage: app.storage })
  assert.equal(reloaded.core.trackMeta('Purchase', data, eventId), false)
  assert.equal(reloaded.scripts.length, 0)
})
