import { useEffect, useMemo, useState } from 'react'
import { eventSalesRestrictedTickets } from '../services/eventSalesPromoters'

const noRestrictions = { status: 'ready', blocked: new Set() }
const loading = { status: 'loading', blocked: new Set() }

export default function useEventSalesTicketAccess(eventId, token) {
  const [response, setResponse] = useState(null)
  const key = eventId && token ? eventId + ':' + token : ''

  useEffect(() => {
    if (!key) return
    let active = true
    eventSalesRestrictedTickets(eventId, token).then(result => {
      if (active) setResponse({
        key,
        status: result.available ? 'ready' : 'unavailable',
        blocked: new Set(result.blocked_ticket_ids),
      })
    }).catch(() => {
      if (active) setResponse({ key, status: 'error', blocked: new Set() })
    })
    return () => { active = false }
  }, [eventId, token, key])

  if (!token) return noRestrictions
  return key && response?.key === key ? response : loading
}

export function useEventSalesCatalog(event, access) {
  return useMemo(() => {
    if (!event || access === noRestrictions) return event
    const allows = id => access.status === 'ready' && !access.blocked.has(id)
    return {
      ...event,
      ticketTypes: event.ticketTypes.filter(ticket => allows(ticket.id)),
      vipLists: event.vipLists?.filter(list => Number(list.price) <= 0 || allows(list.ticketTypeId)),
    }
  }, [event, access])
}
