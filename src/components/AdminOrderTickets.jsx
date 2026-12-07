import {ticketOrdinal} from '../utils/ticketNumbering'
import {useEffect,useRef,useState} from 'react'
import {createPortal} from 'react-dom'
import {QRCodeSVG} from 'qrcode.react'
import {canShowQR} from '../utils/experience'
import {orderPdfTickets} from '../utils/ticketPdfData'
import {shareTicket} from '../services/ticketShare'
import TicketPdfButton from './TicketPdfButton'
import './AdminOrderTickets.css'
export default function AdminOrderTickets({order,onClose}) {
 const dialog=useRef(null),[error,setError]=useState(''),[sharing,setSharing]=useState('')
 const tickets=order.ticketCodes||[]
 const pdfTickets=orderPdfTickets(order)
 const pdfByCode=new Map(pdfTickets.map(ticket=>[ticket.code,ticket]))
 useEffect(()=>{const element=dialog.current;const previous=document.activeElement;element.showModal();return()=>{element.close();previous?.focus?.()}},[])

 async function shareOriginal(ticket) {
  setError('')
  setSharing(ticket.code)
  try {
   await shareTicket(order,ticket,{admin:true})
  } catch(err) {
   setError(err.message||'Não foi possível compartilhar. Você pode salvar o PDF e enviar ao comprador.')
  } finally {
   setSharing('')
  }
 }

 return createPortal(
  <dialog ref={dialog} className="admin-ticket-dialog" aria-labelledby="admin-ticket-title" onCancel={onClose}>
   <div className="admin-ticket-toolbar">
    <h2 id="admin-ticket-title">Ingressos já emitidos</h2>
    <p>{order.eventTitle} • Pedido {order.id}</p>
    <p>Estes são os QR Codes originais da compra. Nenhum novo ingresso será emitido.</p>
    <button type="button" className="ghost-btn" onClick={onClose}>Fechar</button>
    {pdfTickets.length>0&&<TicketPdfButton className="primary-small" tickets={pdfTickets}>PDF de todos os ingressos válidos (4 por página)</TicketPdfButton>}
    {error&&<p role="alert">{error}</p>}
   </div>
   {!tickets.length&&<p>Nenhum ingresso emitido foi encontrado neste pedido. Atualize os pedidos e confira a confirmação do pagamento.</p>}
   <div className="admin-ticket-cards">{tickets.map((ticket,index)=>{
    const number=ticketOrdinal(ticket,index)
    const pdfTicket=pdfByCode.get(ticket.code)
    return <article className="my-ticket admin-original-ticket" key={ticket.code} data-code={ticket.code} data-order-id={order.id}>
     <h2>{order.eventTitle}</h2>
     <p>{ticket.holder?.name||order.buyer?.name}</p>
     <p>{order.ticketName} • {order.batch} • Ingresso {number} de {order.wristbands||tickets.length}</p>
     <p>{order.eventDate} • {order.eventTime}</p>
     {canShowQR(order,ticket)?<>
      <div className="admin-original-qr"><QRCodeSVG value={ticket.code} size={200} marginSize={4} bgColor="#ffffff" fgColor="#000000" role="img" aria-label={'QR do ingresso '+number}/></div>
      <code>{ticket.code}</code>
      <div className="admin-ticket-actions">
       {pdfTicket&&<TicketPdfButton tickets={[pdfTicket]}>PDF deste ingresso</TicketPdfButton>}
       <button type="button" className="ghost-btn" disabled={Boolean(sharing)} onClick={()=>shareOriginal(ticket)}>{sharing===ticket.code?'Preparando link...':'Compartilhar no WhatsApp'}</button>
      </div>
     </>:<p>{ticket.used?'Ingresso já utilizado.':ticket.status==='cancelled'?'Ingresso cancelado.':'Ingresso indisponível enquanto o pagamento não estiver confirmado.'}</p>}
    </article>
   })}</div>
  </dialog>,
  document.body,
 )
}
