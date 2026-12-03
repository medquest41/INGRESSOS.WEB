import { createServer } from 'node:http'
import { Readable } from 'node:stream'
import { pathToFileURL } from 'node:url'

const uuid = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i
const bearer = /^Bearer [a-zA-Z0-9_-]+\.[a-zA-Z0-9_-]+\.[a-zA-Z0-9_-]+$/
const browserId = /^fb\.\d{1,2}\.\d{13}\.\d{1,22}$/
const clickId = /^fb\.\d{1,2}\.\d{13}\.[a-zA-Z0-9_-]{1,450}$/
const replayWindow = 24 * 60 * 60 * 1000
const maxRequestBytes = 2048

function httpsOrigin(value) {
  const url = new URL(value)
  if (url.protocol !== 'https:' || url.origin !== value) throw new Error('Use origens HTTPS exatas, sem caminho.')
  return url.origin
}

export function readMetaCapiConfig(env) {
  const supabaseUrl = httpsOrigin(String(env.SUPABASE_URL || '').replace(/\/$/, ''))
  const supabaseKey = env.SUPABASE_PUBLISHABLE_KEY
  const trustedOrigins = new Set(String(env.META_CAPI_ALLOWED_ORIGINS || '').split(',').map(origin => origin.trim()).filter(Boolean).map(httpsOrigin))
  const pixelId = env.META_PIXEL_ID || ''
  const apiVersion = env.META_GRAPH_API_VERSION || 'v23.0'
  const accessToken = env.META_CAPI_ACCESS_TOKEN
  let legacyRole
  try {
    legacyRole = JSON.parse(Buffer.from(supabaseKey?.split('.')[1] || '', 'base64url').toString()).role
  } catch { /* Publishable keys are not JWTs. */ }
  if (!supabaseKey || !(supabaseKey.startsWith('sb_publishable_') || legacyRole === 'anon')) {
    throw new Error('Informe a chave pública do Supabase em SUPABASE_PUBLISHABLE_KEY.')
  }
  if (!trustedOrigins.size || !/^\d{10,25}$/.test(pixelId) || !/^v\d{2}\.0$/.test(apiVersion) || !accessToken?.trim()) {
    throw new Error('Confira a configuração privada do serviço de conversões.')
  }
  return { supabaseUrl, supabaseKey, trustedOrigins, pixelId, apiVersion, accessToken }
}

async function requestData(request) {
  if (request.headers.get('content-type')?.split(';')[0]?.trim().toLowerCase() !== 'application/json') return null
  if (!request.body || Number(request.headers.get('content-length')) > maxRequestBytes) return null
  let body = ''
  let bytes = 0
  const decoder = new TextDecoder()
  try {
    for await (const chunk of request.body) {
      bytes += chunk.byteLength
      if (bytes > maxRequestBytes) return null
      body += decoder.decode(chunk, { stream: true })
    }
    return JSON.parse(body + decoder.decode())
  } catch {
    return null
  }
}

function purchaseData(order, orderId, ownerId, now) {
  if (order?.id !== orderId || order.user_id !== ownerId || order.status !== 'approved' || order.payment_review !== false
    || (order.payment_status && order.payment_status !== 'approved') || order.test_archived_at
    || order.sale_channel === 'local' || order.payment_method === 'local_cash' || order.source === 'venda_local'
    || !/^\d{1,25}$/.test(order.payment_id || '') || !Number.isSafeInteger(order.total_cents) || order.total_cents <= 0) return null
  const payment = order.payments?.find(item => item.provider === 'mercadopago' && item.provider_id === order.payment_id
    && item.status === 'approved' && item.currency === 'BRL' && item.amount_cents === order.total_cents)
  if (!payment) return null
  const paidTime = Date.parse(order.order_status_history?.find(entry => entry.to_status === 'approved')?.created_at)
  if (!Number.isFinite(paidTime) || paidTime > now || paidTime < now - replayWindow) return null
  const customData = { order_id: order.id, currency: 'BRL', value: order.total_cents / 100 }
  if (uuid.test(order.ticket_type_id)) {
    customData.content_ids = [order.ticket_type_id]
    customData.content_type = 'product'
  }
  if (Number.isSafeInteger(order.quantity) && order.quantity > 0) customData.num_items = order.quantity
  return { eventTime: Math.floor(paidTime / 1000), customData }
}

export function createMetaCapiHandler(config, fetchProvider = fetch, clock = Date.now) {
  return async request => {
    const pathname = new URL(request.url).pathname
    const origin = request.headers.get('origin')
    const originAllowed = config.trustedOrigins.has(origin)
    const cors = originAllowed ? {
      'Access-Control-Allow-Origin': origin,
      'Access-Control-Allow-Headers': 'authorization, content-type',
      'Access-Control-Allow-Methods': 'POST, OPTIONS'
    } : {}
    const headers = { 'Cache-Control': 'no-store', Vary: 'Origin', ...cors }
    const reply = (body, status = 200) => Response.json(body, { status, headers })
    if (pathname === '/healthz' && request.method === 'GET') return reply({ ok: true })
    if (pathname !== '/meta/conversions') return reply({ error: 'not_found' }, 404)
    if (!originAllowed) return reply({ error: 'origin_not_allowed' }, 403)
    if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers })
    if (request.method !== 'POST') return reply({ error: 'method_not_allowed' }, 405)

    const authorization = request.headers.get('authorization') || ''
    if (authorization.length > 8192 || !bearer.test(authorization)) return reply({ error: 'unauthorized' }, 401)
    const body = await requestData(request)
    if (typeof body?.orderId !== 'string' || !uuid.test(body.orderId)) return reply({ error: 'invalid_request' }, 400)
    if (body.marketingConsent !== true) return reply({ sent: false })

    const userData = {}
    if (typeof body.fbp === 'string' && browserId.test(body.fbp)) userData.fbp = body.fbp
    if (typeof body.fbc === 'string' && clickId.test(body.fbc)) userData.fbc = body.fbc
    const userAgent = request.headers.get('user-agent')
    if ((!userData.fbp && !userData.fbc) || !userAgent) return reply({ sent: false })
    userData.client_user_agent = userAgent.slice(0, 512)

    const supabaseHeaders = { apikey: config.supabaseKey, Authorization: authorization }
    const supabaseGet = path => fetchProvider(new URL(path, config.supabaseUrl), {
      headers: supabaseHeaders, redirect: 'error', signal: AbortSignal.timeout(8000)
    })
    try {
      const session = await supabaseGet('/auth/v1/user')
      if ([401, 403].includes(session.status)) return reply({ error: 'unauthorized' }, 401)
      if (!session.ok) return reply({ error: 'validation_unavailable' }, 503)
      const user = await session.json()
      if (typeof user?.id !== 'string' || !uuid.test(user.id)) return reply({ error: 'unauthorized' }, 401)

      const orderId = body.orderId.toLowerCase()
      const query = new URLSearchParams({
        select: 'id,user_id,ticket_type_id,quantity,status,total_cents,payment_id,payment_method,payment_status,payment_review,test_archived_at,source,sale_channel:snapshot->>saleChannel,payments(provider,provider_id,status,amount_cents,currency),order_status_history(to_status,created_at)',
        id: 'eq.' + orderId,
        user_id: 'eq.' + user.id,
        'payments.provider': 'eq.mercadopago',
        'payments.status': 'eq.approved',
        'order_status_history.to_status': 'eq.approved',
        'order_status_history.order': 'created_at.desc',
        'order_status_history.limit': '1',
        limit: '1'
      })
      const result = await supabaseGet('/rest/v1/orders?' + query)
      if (!result.ok) return reply({ error: 'validation_unavailable' }, 503)
      const [order] = await result.json()
      const purchase = purchaseData(order, orderId, user.id, clock())
      if (!purchase) return reply({ sent: false })

      const eventId = 'purchase_' + orderId
      const response = await fetchProvider(new URL('/' + config.apiVersion + '/' + config.pixelId + '/events', 'https://graph.facebook.com'), {
        method: 'POST',
        headers: { Authorization: 'Bearer ' + config.accessToken, 'Content-Type': 'application/json' },
        redirect: 'error',
        signal: AbortSignal.timeout(8000),
        body: JSON.stringify({ data: [{
          event_name: 'Purchase',
          event_id: eventId,
          event_time: purchase.eventTime,
          action_source: 'website',
          event_source_url: origin + '/ingressos',
          user_data: userData,
          custom_data: purchase.customData
        }] })
      })
      if (!response.ok || (await response.json()).events_received !== 1) return reply({ error: 'delivery_unavailable' }, 502)
      return reply({ sent: true, eventId })
    } catch {
      return reply({ error: 'tracking_unavailable' }, 503)
    }
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const handleRequest = createMetaCapiHandler(readMetaCapiConfig(process.env))
  createServer(async (request, response) => {
    try {
      const method = request.method
      const hasBody = method !== 'GET' && method !== 'HEAD'
      const input = new Request(new URL(request.url, 'http://localhost'), {
        method, headers: request.headers, ...(hasBody ? { body: Readable.toWeb(request), duplex: 'half' } : {})
      })
      const result = await handleRequest(input)
      const body = await result.text()
      response.writeHead(result.status, Object.fromEntries(result.headers))
      response.end(body)
    } catch {
      response.writeHead(400, { 'Cache-Control': 'no-store' })
      response.end()
    }
  }).listen(Number(process.env.PORT || 10000), '0.0.0.0')
}
