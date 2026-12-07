import {useEffect,useState} from 'react'
import {QRCodeSVG} from 'qrcode.react'
import TicketPdfButton from '../components/TicketPdfButton'
import {supabase,result} from '../lib/supabase'
import {sharedPdfTicket} from '../utils/ticketPdfData'
import './SharedTicket.css'

export default function SharedTicket() {
 const [ticket,setTicket]=useState(null)
 const [error,setError]=useState(supabase?'':'Compartilhamento seguro disponível no ambiente online.')
 useEffect(()=>{
  if(!supabase)return
  let live=true
  const token=location.hash.slice(1)
  result(supabase.rpc('read_ticket_share',{secret:token})).then(ticket=>{
   if(live)setTicket(ticket)
  }).catch(error=>{
   if(live)setError(error.message)
  })
  const referrer=document.createElement('meta')
  referrer.name='referrer'
  referrer.content='no-referrer'
  document.head.append(referrer)
  const robots=document.createElement('meta')
  robots.name='robots'
  robots.content='noindex,nofollow'
  document.head.append(robots)
  return()=>{live=false;referrer.remove();robots.remove()}
 },[])
 const pdfTicket=ticket&&sharedPdfTicket(ticket)

 return <main className="institutional16 shared-ticket-page">
  <h1>Ingresso compartilhado</h1>
  <p>Link protegido com validade de 24 horas. Quem tem este link pode visualizar o ingresso; envie apenas ao portador.</p>
  {error&&<p role="alert">{error}</p>}
  {ticket&&<article className="my-ticket shared-ticket-card">
   <h2>{ticket.eventTitle}</h2>
   <p>{ticket.holderName}</p>
   <p>{ticket.ticketName} • {ticket.batch}</p>
   <p>{ticket.eventDate} • {ticket.eventTime}</p>
   <div className="shared-ticket-qr"><QRCodeSVG value={ticket.code} size={200} marginSize={4} bgColor="#ffffff" fgColor="#000000" role="img" aria-label="QR Code do ingresso"/></div>
   <code className="shared-ticket-code">{ticket.code}</code>
   {pdfTicket&&<TicketPdfButton className="primary-small shared-ticket-print" tickets={[pdfTicket]}>PDF / Salvar ingresso</TicketPdfButton>}
  </article>}
 </main>
}
