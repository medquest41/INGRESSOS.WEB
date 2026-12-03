import {calculateFees} from './fees.js'
import {trackMeta} from '../services/metaPixel.js'

export function metaTicketParams(ticketId, total, quantity) {
  if (!ticketId || !Number.isFinite(total) || total < 0 || !Number.isInteger(quantity) || quantity < 1) return null
  return {content_ids:[String(ticketId)],content_type:'product',currency:'BRL',value:total,num_items:quantity}
}

export function trackTicketChoice(event, ticket) {
  if (!event?.published || event.archived || !ticket?.id || ticket.soldInPerson || ticket.active === false) return
  try {
    const {total}=calculateFees(ticket.price,0,event.feeRate??0.1,event.feePayer||'buyer')
    const params=metaTicketParams(ticket.id,total,1)
    if (params) trackMeta('AddToCart',params)
  } catch { /* Optional measurement must leave ticket selection usable. */ }
}
