import { canShowQR } from './experience.js'
import { ticketOrdinal } from './ticketNumbering.js'

export function groupTicketsForPrint(tickets) {
  return Array.from({ length: Math.ceil(tickets.length / 4) }, (_, index) => tickets.slice(index * 4, index * 4 + 4))
}

export function orderPdfTicket(order, ticket, index) {
  if (!ticket?.code || !canShowQR(order, ticket)) return null

  return {
    code: ticket.code,
    eventTitle: order.eventTitle,
    holderName: ticket.holder?.name || order.buyer?.name,
    ticketName: order.ticketName,
    batch: order.batch,
    eventDate: order.eventDate,
    eventTime: order.eventTime,
    number: ticketOrdinal(ticket, index),
    total: order.ticketCodes?.length || order.quantity,
    orderId: order.id,
  }
}

export function orderPdfTickets(order) {
  return (order.ticketCodes || []).map((ticket, index) => orderPdfTicket(order, ticket, index)).filter(Boolean)
}

export function sharedPdfTicket(ticket) {
  return {
    code: ticket.code,
    eventTitle: ticket.eventTitle,
    holderName: ticket.holderName,
    ticketName: ticket.ticketName,
    batch: ticket.batch,
    eventDate: ticket.eventDate,
    eventTime: ticket.eventTime,
  }
}
