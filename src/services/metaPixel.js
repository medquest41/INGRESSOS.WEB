const PIXEL_ID = '1728816955462161'
const CONSENT_KEY = 'ingressos_cookies'
const PURCHASE_KEY = 'ingressos_meta_purchase:'
const PURCHASE_TTL = 48 * 60 * 60 * 1000
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const PUBLIC_ID = /^[a-z0-9][a-z0-9_-]{0,119}$/i
const EVENTS = new Set(['PageView', 'ViewContent', 'AddToCart', 'InitiateCheckout', 'AddPaymentInfo', 'Purchase', 'Contact'])
const PUBLIC_PATH = /^(?:\/|\/(?:eventos|checkout|login|criar-evento|promotores)\/?|\/(?:evento|organizador|institucional)\/[a-z0-9][a-z0-9_-]{0,119}\/?)$/i
const TICKETS_PATH = /^\/(?:meus-)?ingressos\/?$/
const PUBLIC_FRAGMENTS = new Set(['', '#eventos', '#experiencia', '#ingressos'])
const ATTRIBUTION = /^utm_(?:source|medium|campaign|id|term|content)$/

let sdkScript
let sdkReady = false
let initialized = false
let sdkConsent = false
let pending = []
const purchases = new Set()

export function readMarketingConsent() {
  try {
    return JSON.parse(window.localStorage.getItem(CONSENT_KEY) || 'null')?.marketing === true
  } catch {
    return false
  }
}

export function metaPurchaseId(orderId) {
  return typeof orderId === 'string' && UUID.test(orderId) ? 'purchase_' + orderId.toLowerCase() : undefined
}

function validQuery(url, purchaseOrderId) {
  const seen = new Set()
  for (const [key, value] of url.searchParams) {
    if (seen.has(key)) return false
    seen.add(key)
    if (key === 'payment' && purchaseOrderId && value.toLowerCase() === purchaseOrderId) continue
    if (TICKETS_PATH.test(url.pathname)) return false
    if (key === 'fbclid' && /^[a-z0-9_-]{1,256}$/i.test(value)) continue
    if ((ATTRIBUTION.test(key) || key === 'ref' || key === 'campaign') && PUBLIC_ID.test(value) && !/^\d{10,11}$/.test(value)) continue
    if (/^\/checkout\/?$/.test(url.pathname) && (
      (['event', 'ticket'].includes(key) && PUBLIC_ID.test(value)) ||
      (key === 'q' && /^\d{1,3}$/.test(value)) ||
      (key === 'vip' && UUID.test(value))
    )) continue
    return false
  }
  return true
}

function validPath(url, purchaseOrderId) {
  if (!PUBLIC_FRAGMENTS.has(url.hash)) return false
  if (TICKETS_PATH.test(url.pathname)) return Boolean(purchaseOrderId) && validQuery(url, purchaseOrderId)
  return PUBLIC_PATH.test(url.pathname) && validQuery(url)
}

function safeLocation(purchaseOrderId) {
  try {
    const url = new URL(window.location.href)
    if (url.protocol !== 'https:' || !validPath(url, purchaseOrderId)) return false
    const referrer = window.document.referrer
    if (!referrer) return true
    const source = new URL(referrer)
    return source.origin === url.origin
      ? validPath(source, purchaseOrderId)
      : source.pathname === '/' && !source.search && !source.hash
  } catch {
    return false
  }
}

export function syncMetaConsent() {
  const allowed = readMarketingConsent()
  if (!allowed) pending = []
  if (sdkConsent && !allowed) {
    sdkConsent = false
    try { window.fbq('consent', 'revoke') } catch { /* Marketing must never interrupt the site. */ }
    try {
      const host = new URL(window.location.href).hostname
      for (const name of ['_fbp', '_fbc']) {
        const expired = `${name}=; Max-Age=0; Path=/; Secure; SameSite=Lax`
        window.document.cookie = expired
        window.document.cookie = `${expired}; Domain=${host}`
      }
    } catch { /* Cookie access may be blocked. */ }
  }
  return allowed
}

function initializePixel() {
  if (initialized) return
  window.fbq.disablePushState = true
  window.fbq('consent', 'grant')
  window.fbq('set', 'autoConfig', false, PIXEL_ID)
  window.fbq('init', PIXEL_ID)
  sdkConsent = true
  initialized = true
}

function alreadyTracked(eventId) {
  if (purchases.has(eventId)) return true
  try { return Number(window.localStorage.getItem(PURCHASE_KEY + eventId)) > Date.now() - PURCHASE_TTL }
  catch { return false }
}

function dispatch(event) {
  if (event.orderId && alreadyTracked(event.eventId)) return
  initializePixel()
  if (!sdkConsent) {
    window.fbq('consent', 'grant')
    sdkConsent = true
  }
  window.fbq('trackSingle', PIXEL_ID, event.name, event.data, event.eventId ? { eventID: event.eventId } : {})
  if (event.orderId) {
    purchases.add(event.eventId)
    try {
      const storage = window.localStorage
      for (let index = storage.length - 1; index >= 0; index--) {
        const key = storage.key(index)
        if (key?.startsWith(PURCHASE_KEY) && Number(storage.getItem(key)) <= Date.now() - PURCHASE_TTL) storage.removeItem(key)
      }
      storage.setItem(PURCHASE_KEY + event.eventId, String(Date.now()))
    } catch { /* Session memory still prevents repeats. */ }
  }
}

function flush() {
  if (!syncMetaConsent()) return
  const events = pending
  pending = []
  for (const event of events) {
    if (event.url === window.location.href && safeLocation(event.orderId)) {
      try { dispatch(event) } catch { /* Marketing must never interrupt the site. */ }
    }
  }
}

function createShim() {
  const fbq = function (...args) {
    if (fbq.callMethod) fbq.callMethod(...args)
    else fbq.queue.push(args)
  }
  fbq.push = fbq
  fbq.loaded = true
  fbq.version = '2.0'
  fbq.queue = []
  return fbq
}

function loadPixel() {
  if (sdkScript) return
  if (!window.fbq) window.fbq = createShim()
  window._fbq ||= window.fbq
  window.fbq.disablePushState = true
  if (typeof window.fbq.callMethod === 'function') {
    sdkReady = true
    flush()
    return
  }
  sdkScript = window.document.createElement('script')
  sdkScript.async = true
  sdkScript.referrerPolicy = 'no-referrer'
  sdkScript.src = 'https://connect.facebook.net/en_US/fbevents.js'
  sdkScript.addEventListener('load', () => {
    sdkReady = true
    flush()
  }, { once: true })
  sdkScript.addEventListener('error', () => {
    sdkScript.remove()
    sdkScript = undefined
    pending = []
  }, { once: true })
  window.document.head.append(sdkScript)
}

function eventData(params, orderId) {
  const data = {}
  if (Number.isFinite(params.value) && params.value >= 0) data.value = params.value
  if (params.currency === 'BRL') data.currency = 'BRL'
  if (params.content_type === 'product') data.content_type = 'product'
  if (Array.isArray(params.content_ids)) {
    const ids = params.content_ids.slice(0, 20).filter(value => typeof value === 'string' && UUID.test(value))
    if (ids.length) data.content_ids = ids
  }
  if (Number.isSafeInteger(params.num_items) && params.num_items > 0 && params.num_items <= 1000) data.num_items = params.num_items
  if (orderId) data.order_id = orderId
  return data
}

export function trackMeta(name, params = {}, eventId) {
  if (import.meta.env?.PROD === false || import.meta.env?.MODE === 'demo' || !EVENTS.has(name) || !readMarketingConsent()) return false
  const orderId = name === 'Purchase' && typeof eventId === 'string' && eventId.startsWith('purchase_') ? eventId.slice(9) : null
  if (!params || typeof params !== 'object' || !safeLocation(orderId)) return false
  const url = window.location.href
  pending = pending.filter(event => event.url === url)
  if (name === 'Purchase' && (
    !orderId || metaPurchaseId(orderId) !== eventId ||
    (params.order_id !== undefined && params.order_id !== orderId) ||
    !Number.isFinite(params.value) || params.value <= 0 || params.currency !== 'BRL' ||
    alreadyTracked(eventId) || pending.some(event => event.eventId === eventId)
  )) return false
  const event = {
    name,
    orderId,
    data: eventData(params, orderId),
    eventId: orderId || (typeof eventId === 'string' && UUID.test(eventId)) ? eventId : undefined,
    url,
  }
  try {
    if (sdkReady) {
      if (!syncMetaConsent()) return false
      dispatch(event)
    } else {
      pending = [...pending.slice(-49), event]
      loadPixel()
    }
    return true
  } catch {
    pending = pending.filter(item => item !== event)
    return false
  }
}
