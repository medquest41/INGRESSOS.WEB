import {closeSoldOutSales,preserveRemovedTickets} from '../utils/soldOutCelebration.js'
/* oxlint-disable react/only-export-components -- Context provider and shared hook are intentionally colocated. */
import { createContext, useContext, useEffect, useState } from 'react'
import {createDemoLocalSale} from '../utils/localSale'
import { defaultEvents } from '../data/defaultEvents'
import { getEventSlug } from '../utils/eventSlug'
import { PRIMARY_ADMIN_EMAIL, useAuth } from './AuthStore'
import { canManage, ownsEvent, ownsOrder, quote, validateBuyer, checkTicket, approved, remaining } from '../utils/commerce'
import { validateParticipants } from '../utils/experience'
import { mockPayment } from '../services/payment'
import { calculateFees, payoutAmount } from '../utils/fees'
import {isExclusiveSaleUnit} from '../utils/unitSelection'
const EventContext = createContext(null)
const KEY = 'ingressos_platform_v2'
function read(key, fallback) {
  const raw = localStorage.getItem(key)
  if (!raw) return fallback
  try { return JSON.parse(raw) } catch { throw new Error('Dados locais inválidos. Preserve o armazenamento e restaure um backup: ' + key) }
}
function normalize(event) {
  return { ...event, id: String(event.id), slug: getEventSlug(event), archived: Boolean(event.archived), published: event.published !== false, feeRate: event.feeRate == null || event.feeRate === '' ? 0.1 : (Number.isFinite(Number(event.feeRate)) ? Number(event.feeRate) : 0.1), feeEditableByOrganizer: Boolean(event.feeEditableByOrganizer), organizerId: event.organizerId || 'org-main', organizerName: event.organizerName || 'Organização principal', ticketTypes: (event.ticketTypes || []).map(t => ({ ...t, id: String(t.id), price: Number(t.price) || 0, available: Number(t.available) || 0 })) }
}
function load() {
  return read(KEY, null) || { events: read('ingressos_events_v1', defaultEvents).map(normalize), orders: read('ingressos_orders_v1', []), coupons: [], history: [] }
}
async function transaction(callback) {
  if (!navigator.locks) throw new Error('Use um navegador atualizado em localhost ou HTTPS para comprar e fazer check-in.')
  return navigator.locks.request('ingressos-platform', callback)
}
export function LocalEventProvider({ children }) {
  const { currentUser } = useAuth()
  const [data, setData] = useState(load)
  useEffect(() => {
    const sync = e => { if (e.key === KEY) setData(load()) }
    window.addEventListener('storage', sync)
    return () => window.removeEventListener('storage', sync)
  }, [])
  async function mutate(action, eventId, callback) {
    return transaction(async () => {
      const fresh = load()
      const result = await callback(fresh)
      fresh.history.unshift({ id: crypto.randomUUID(), at: new Date().toISOString(), action, eventId, actor: currentUser?.name || 'Visitante' })
      localStorage.setItem(KEY, JSON.stringify(fresh))
      setData(fresh)
      return result
    })
  }
  async function saveEvent(input) {
    return mutate('Evento salvo', input.id, fresh => {
      const old = fresh.events.find(e => e.id === input.id)
      if (!canManage(currentUser, old || input)) throw new Error('Sem permissão para editar este evento.')
      const event = normalize(closeSoldOutSales(preserveRemovedTickets(input,old?.ticketTypes)))
      for(const ticket of event.ticketTypes){
        const saved=old?.ticketTypes.find(item=>item.id===ticket.id)
        ticket.soldInPerson=saved?.soldInPerson===true
        if(ticket.soldInPerson&&!isExclusiveSaleUnit({...ticket,retiredForSales:false})){
          throw new Error('Desfaça a marca de vendido presencialmente antes de alterar o tipo ou estoque da unidade.')
        }
      }
      if(currentUser.role!=='admin'||currentUser.email!==PRIMARY_ADMIN_EMAIL){for(const key of ['activityMode','activityMin','activityMax'])event[key]=old?.[key]}
      if(!['Livre','12+','14+','16+','18+'].includes(event.ageRating||'Livre'))throw Error('Classificação inválida.')
      const primaryAdmin = currentUser.role === 'admin' && String(currentUser.email || '').toLowerCase() === PRIMARY_ADMIN_EMAIL
      if (!primaryAdmin) {
        if (currentUser.role !== 'admin') { event.organizerId = currentUser.organizerId; event.organizerName = currentUser.organizerName }
        event.feeRate = Number(old?.feeRate ?? 0.1)
        event.feeEditableByOrganizer = false
      } else {
        event.feeRate = Math.min(1, Math.max(0, Number(event.feeRate) || 0))
      }
      event.feeEditableByOrganizer = false
      if(input.feeRate==='')throw new Error('Informe a taxa.');
      calculateFees(0,0,event.feeRate??0.1,event.feePayer||'buyer')
      if (!event.title?.trim() || !event.slug) throw new Error('Informe o nome e o slug do evento.')
      if (fresh.events.some(e => e.id !== event.id && e.slug === event.slug)) throw new Error('Este link já pertence a outro evento.')
      if (new Set(event.ticketTypes.map(t => t.id)).size !== event.ticketTypes.length || event.ticketTypes.some(t => !t.name?.trim() || !Number.isFinite(t.price) || t.price < 0 || !Number.isInteger(t.available) || t.available < 0)) throw new Error('Verifique nomes, preços e quantidades dos lotes.')
      for (const ticket of old?.ticketTypes || []) {
        const sold = fresh.orders.filter(o => approved(o) && o.eventId === event.id && o.ticketId === ticket.id).reduce((n, o) => n + o.quantity, 0)
        const updated = event.ticketTypes.find(t => t.id === ticket.id)
        if (sold && (!updated || updated.available < sold)) throw new Error('Não remova lotes vendidos nem reduza a capacidade abaixo das vendas.')
      }
      for(const t of event.ticketTypes)if(t.type==='camarote'&&(t.available!==1||!Number.isInteger(Number(t.wristbands))||Number(t.wristbands)<1||Number(t.wristbands)>100))throw Error('Camarote: estoque 1 e entre 1 e 100 pulseiras.');
      for(const t of old?.ticketTypes||[]){const n=event.ticketTypes.find(x=>x.id===t.id);if(n&&(t.type==='camarote'||n.type==='camarote')&&fresh.orders.some(o=>o.ticketId===t.id)&&(n.type!==t.type||Number(n.wristbands)!==Number(t.wristbands)))throw Error('Preserve modalidade e pulseiras dos camarotes com histórico.')}
      fresh.events = old ? fresh.events.map(e => e.id === event.id ? event : e) : [event, ...fresh.events]
    })
  }
  async function setUnitSoldInPerson(eventId,ticketId,sold){
    return mutate(sold?'Unidade marcada como vendida presencialmente':'Marcação de venda presencial removida',eventId,fresh=>{
      const event=fresh.events.find(item=>item.id===eventId)
      if(!currentUser?.active||currentUser.guest||!canManage(currentUser,event))throw new Error('Sem permissão para editar esta unidade.')
      const ticket=event.ticketTypes.find(item=>item.id===ticketId)
      if(typeof sold!=='boolean'||!isExclusiveSaleUnit(ticket))throw new Error('A marcação vale para uma unidade exclusiva já cadastrada.')
      if(sold&&fresh.orders.some(order=>String(order.eventId)===String(eventId)&&order.ticketId===ticketId&&
        (order.status==='approved'||!order.status||order.paymentReview||
          order.status==='pending'&&(!order.expiresAt||Date.parse(order.expiresAt)>Date.now())))){
        throw new Error('Esta unidade já tem um pedido pago ou uma reserva em andamento.')
      }
      ticket.soldInPerson=sold
      return sold
    })
  }
  async function deleteEvent(eventId) {
    return mutate('Evento excluído', eventId, fresh => {
      const event = fresh.events.find(e => e.id === eventId)
      if (!canManage(currentUser, event)) throw new Error('Sem permissão para excluir este evento.')
      if (fresh.orders.some(order => order.eventId === eventId)) throw new Error('Este evento possui pedidos e não pode ser excluído. Use Arquivar para preservar o histórico.')
      fresh.events = fresh.events.filter(e => e.id !== eventId)
      fresh.coupons = fresh.coupons.filter(c => c.eventId !== eventId)
    })
  }
  async function placeOrder(input) {
    if (!currentUser) throw new Error('Entre na sua conta para comprar.')
    return mutate('Pedido aprovado (simulação)', input.eventId, async fresh => {
      const duplicate = fresh.orders.find(o => o.idempotencyKey === input.idempotencyKey && o.userId === currentUser.id)
      if (duplicate) return duplicate
      const event = fresh.events.find(e => e.id === input.eventId)
      const ticket = event?.ticketTypes.find(t => t.id === input.ticketId)
      const buyer = { ...input.buyer, email: currentUser.guest ? input.buyer.email : currentUser.email }
      const holders=validateParticipants(event,ticket?.type==='camarote'?Number(ticket.wristbands||8):input.quantity,buyer,Array.from({length:ticket?.type==='camarote'?Number(ticket.wristbands||8):input.quantity},(_,i)=>buyer.participants?.[i]||(i===0?buyer:{})),buyer.participantMode||'same',buyer.ageConfirmed)
      validateBuyer(buyer)
      const totals = quote(event, ticket, input.quantity, input.coupon, fresh.coupons, fresh.orders)
      const vip=buyer.vipListId?(event.vipLists||[]).find(l=>l.id===buyer.vipListId):null
      const vipRows=read('ingressos_vip_v16',[])
      if(buyer.vipListId){if(!vip||input.quantity!==1||vip.active===false||vip.visible===false||(vip.deadline&&new Date(vip.deadline)<=new Date())||vip.ticketTypeId!==ticket.id||Number(vip.price)!==ticket.price)throw Error('Lista VIP indisponível.');if(vipRows.filter(r=>r.eventId===event.id&&r.listId===vip.id&&r.status!=='cancelled').length>=vip.limit)throw Error('Lista VIP esgotada.');if(vipRows.some(r=>r.eventId===event.id&&r.listId===vip.id&&r.cpf===buyer.cpf.replace(/\D/g,'')))throw Error('CPF já inscrito.')}

      const payment = await mockPayment(input.method, input.outcome)
      const order = { id: 'PED-' + crypto.randomUUID(), idempotencyKey: input.idempotencyKey, createdAt: new Date().toISOString(), userId: currentUser.id, eventId: event.id, organizerId: event.organizerId, eventTitle: event.title, eventImage: event.image, eventDate: event.date, eventTime: event.time, ticketId: ticket.id, ticketName: ticket.name, sector: ticket.sector || ticket.name, batch: ticket.batch, wristbands:ticket.type==='camarote'?Number(ticket.wristbands||8):undefined, unitLabel: ticket.type==='camarote'?'Pulseira individual do camarote':ticket.type === 'table' ? 'Mesa/camarote — entrada única do grupo' : 'Individual', quantity: input.quantity, buyer, method: input.method, source: String(input.source || 'direto').slice(0, 120), platformFeeRate: Number(event.feeRate ?? 0.1), ...totals,providerFee:0,payoutStatus:'pending', ...payment, ticketCodes: Array.from({ length: ticket.type==='camarote'?Number(ticket.wristbands||8):input.quantity }, (_,i) => ({ holder:holders[i], number:i+1, code: 'ING-' + crypto.randomUUID().toUpperCase(), used: false })) }
      if(vip){vipRows.push({...buyer,id:crypto.randomUUID(),cpf:buyer.cpf.replace(/\D/g,''),eventId:event.id,listId:vip.id,userId:currentUser.id,orderId:order.id,status:'confirmed',createdAt:order.createdAt});localStorage.setItem('ingressos_vip_v16',JSON.stringify(vipRows))}
      fresh.orders.unshift(order)
      return order
    })
  }
  async function markTicketUsed(code, eventId) {
    return transaction(() => {
      const fresh = load()
      const result = checkTicket(fresh.orders, fresh.events, currentUser, code.trim())
      if (eventId && result.order && String(result.order.eventId) !== String(eventId)) return { found: false, wrongEvent: true }
      if (result.found && !result.alreadyUsed && !result.cancelled) {
        result.ticket.used = true
        result.ticket.usedAt = new Date().toISOString()
        result.ticket.usedBy = currentUser.id
        const vipRows=read('ingressos_vip_v16',[]);vipRows.filter(r=>r.orderId===result.order.id).forEach(r=>{r.status='used';r.usedAt=result.ticket.usedAt});localStorage.setItem('ingressos_vip_v16',JSON.stringify(vipRows))
        fresh.history.unshift({ id: crypto.randomUUID(), at: result.ticket.usedAt, eventId: result.order.eventId, action: 'Check-in confirmado', actor: currentUser.name })
        localStorage.setItem(KEY, JSON.stringify(fresh))
        setData(fresh)
      }
      return result
    })
  }
  async function cancelOrder(id) {
    return mutate('Pedido cancelado (simulação)', data.orders.find(o => o.id === id)?.eventId, fresh => {
      const order = fresh.orders.find(o => o.id === id)
      if (!order || !['admin', 'organizador', 'financeiro'].includes(currentUser?.role) || !ownsEvent(currentUser, fresh.events.find(e => e.id === order.eventId))) throw new Error('Sem permissão para cancelar.')
      if (order.ticketCodes.some(t => t.used)) throw new Error('Pedido com entrada utilizada não pode ser cancelado.')
      order.status = 'cancelled'
      const vipRows=read('ingressos_vip_v16',[]);vipRows.filter(r=>r.orderId===order.id).forEach(r=>{r.status='cancelled'});localStorage.setItem('ingressos_vip_v16',JSON.stringify(vipRows))
      order.cancelledAt = new Date().toISOString()
    })
  }
  async function saveCoupon(coupon) {
    return mutate('Cupom atualizado', coupon.eventId, fresh => {
      if (!canManage(currentUser, fresh.events.find(e => e.id === coupon.eventId))) throw new Error('Sem permissão.')
      const item = { ...coupon, code: coupon.code.trim().toUpperCase(), value: Number(coupon.value), limit: Number(coupon.limit) || 0, id: coupon.id || crypto.randomUUID() }
      if (!/^[A-Z0-9_-]{2,30}$/.test(item.code) || !Number.isFinite(item.value) || item.value <= 0 || !['percent', 'fixed'].includes(item.type) || (item.type === 'percent' && item.value > 100) || !Number.isInteger(item.limit) || item.limit < 0) throw new Error('Informe código, valor e limite válidos.')
      if (fresh.coupons.some(c => c.id !== item.id && c.eventId === item.eventId && c.code === item.code)) throw new Error('Cupom já cadastrado neste evento.')
      fresh.coupons = [item, ...fresh.coupons.filter(c => c.id !== item.id)]
    })
  }
  async function recordPayout(id, reference) {
    return mutate('Repasse registrado (simulação)', data.orders.find(o=>o.id===id)?.eventId, fresh=>{
      if(currentUser?.role!=='admin')throw new Error('Somente a administração registra repasses.')
      const order=fresh.orders.find(o=>o.id===id)
      if(!order||order.status!=='approved'||payoutAmount(order)==null||payoutAmount(order)<=0||order.payoutStatus==='paid')throw new Error('Repasse indisponível.')
      if(reference.trim().length<3||reference.trim().length>200)throw new Error('Informe a referência da transferência.')
      order.payoutActual=payoutAmount(order);order.payoutStatus='paid';order.payoutAt=new Date().toISOString();order.payoutReference=reference.trim()
    })
  }
  const events = data.events.filter(e => (e.published && !e.archived) || ownsEvent(currentUser, e))
  const orders = data.orders.filter(o => ownsOrder(currentUser, o) || (['admin', 'organizador', 'financeiro', 'checkin'].includes(currentUser?.role) && ownsEvent(currentUser, data.events.find(e => e.id === o.eventId))))
  const createLocalSale=input=>mutate('Venda local registrada sem taxa',input.eventId,fresh=>createDemoLocalSale(fresh,currentUser,input))
  return <EventContext.Provider value={{ events, orders, recordPayout, createLocalSale, saveEvent, setUnitSoldInPerson, deleteEvent, placeOrder, cancelOrder, markTicketUsed, saveCoupon, coupons: data.coupons.filter(c => ownsEvent(currentUser, data.events.find(e => e.id === c.eventId))), history: data.history.filter(h => currentUser?.role === 'admin' || ownsEvent(currentUser, data.events.find(e => e.id === h.eventId))), getRemaining: (event, ticket) => remaining(event, ticket, data.orders), getQuote: (event, ticket, quantity, coupon) => quote(event, ticket, quantity, coupon, data.coupons, data.orders) }}>{children}</EventContext.Provider>
}
export function useLocalEventStore() {
  const ctx = useContext(EventContext)
  if (!ctx) throw new Error('useEventStore precisa estar dentro de EventProvider')
  return ctx
}
