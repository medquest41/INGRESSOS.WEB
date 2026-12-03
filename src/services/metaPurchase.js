import { metaPurchaseId, readMarketingConsent, trackMeta } from './metaPixel.js'

const pendingKey = 'ingressos_meta_pending_orders_v1'
const lifetimeMs = 24 * 60 * 60 * 1000
const requests = new Set()
const capiUrl = import.meta.env?.VITE_META_CAPI_URL
const production = import.meta.env?.DEV !== true

function readPending() {
  try {
    const saved = JSON.parse(localStorage.getItem(pendingKey) || '{}')
    if (!saved || typeof saved !== 'object') return {}
    const cutoff = Date.now() - lifetimeMs
    const entries = Object.entries(saved)
    const pending = entries.filter(([id, entry]) => metaPurchaseId(id) && entry && entry.at > cutoff)
    if (pending.length !== entries.length) writePending(Object.fromEntries(pending))
    return Object.fromEntries(pending)
  } catch { return {} }
}

function writePending(records) {
  try { localStorage.setItem(pendingKey, JSON.stringify(records)) }
  catch { /* Optional measurement must never interfere with checkout. */ }
}

export function syncMetaPurchaseConsent() {
  if (readMarketingConsent()) {
    readPending()
    return
  }
  try { localStorage.removeItem(pendingKey) } catch { /* Optional storage. */ }
}

export function rememberMetaPurchase(orderId) {
  if (!production || !readMarketingConsent() || !metaPurchaseId(orderId)) return
  const pending = readPending()
  if (pending[orderId]) return
  pending[orderId] = { at: Date.now() }
  const latest = Object.entries(pending).sort((a, b) => b[1].at - a[1].at).slice(0, 25)
  writePending(Object.fromEntries(latest))
}

export function metaPurchasePayload(order, currentUserId, rememberedAt, now = Date.now()) {
  if (!metaPurchaseId(order?.id) || order.userId !== currentUserId || !currentUserId || !order.verifiedOnlinePayment) return null
  const approvalTimes = (order.orderHistory || []).filter(item => item.to_status === 'approved').map(item => Date.parse(item.created_at)).filter(Number.isFinite)
  const approvedAt = Math.max(...approvalTimes)
  if (!Number.isFinite(rememberedAt) || approvedAt < Math.max(rememberedAt - 60_000, now - lifetimeMs) || approvedAt > now + 60_000) return null
  return {
    order_id: order.id,
    currency: 'BRL',
    value: order.total,
    content_type: 'product',
    content_ids: [order.ticketId],
    num_items: order.quantity,
  }
}

function attributionCookie(name) {
  return document.cookie.split(';').map(part => part.trim()).find(part => part.startsWith(name + '='))?.slice(name.length + 1)
}

async function sendCapiPurchase(orderId, eventId, getAccessToken) {
  if (!capiUrl || requests.has(orderId)) return
  requests.add(orderId)
  try {
    const url = new URL(capiUrl)
    if (url.protocol !== 'https:' || url.username || url.password || url.search || url.hash || url.pathname !== '/meta/conversions') return
    const token = await getAccessToken()
    if (!token || !readMarketingConsent() || !readPending()[orderId]) return
    const fbp = attributionCookie('_fbp')
    const fbc = attributionCookie('_fbc')
    if (!fbp && !fbc) return
    const response = await fetch(url.href, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ orderId, marketingConsent: true, fbp, fbc }),
      credentials: 'omit',
      referrerPolicy: 'no-referrer',
      redirect: 'error',
      keepalive: true,
      signal: AbortSignal.timeout(30_000),
    })
    if (!response.ok) return
    const result = await response.json()
    const pending = readPending()
    if (result.sent === true && result.eventId === eventId && pending[orderId] && readMarketingConsent()) {
      pending[orderId].capiSent = true
      writePending(pending)
    }
  } catch { /* Browser reporting and payment confirmation are independent. */ }
  finally { requests.delete(orderId) }
}

export function trackMetaPurchases(orders, userId, getAccessToken) {
  if (!production || !readMarketingConsent()) return
  const pending = readPending()
  for (const order of orders) {
    const record = pending[order.id]
    if (!record) continue
    const payload = metaPurchasePayload(order, userId, record.at)
    if (!payload) continue
    const eventId = metaPurchaseId(order.id)
    trackMeta('Purchase', payload, eventId)
    if (!record.capiSent) void sendCapiPurchase(order.id, eventId, getAccessToken)
  }
}
