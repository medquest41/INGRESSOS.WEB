import EventSeating from '../components/EventSeating'
import {requiredUnitCategory} from '../utils/unitSelection'
import CheckoutSeating from '../components/CheckoutSeating'
import BirthDateInput from '../components/BirthDateInput'
/* oxlint-disable react/set-state-in-effect -- Debounced server quote must invalidate stale amounts immediately. */
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import { ArrowLeft, CreditCard, QrCode } from 'lucide-react'
import Brand from '../components/Brand'
import Participants from '../components/Participants'
import { needsAgeConfirmation, validateParticipants } from '../utils/experience'
import { useEventStore } from '../store/EventStore'
import { useAuth } from '../store/AuthStore'
import { getEventPublicPath } from '../utils/eventSlug'
import InlinePayment from '../components/InlinePayment'
import { getPaymentCapabilities } from '../services/inlinePayment'
import {rememberMetaPurchase} from '../services/metaPurchase.js'
import {trackTicketChoice} from '../utils/metaFunnel.js'
import useMetaFunnelView from '../hooks/useMetaFunnelView.js'
import { getEventSalesReferral } from '../services/eventSalesPromoters'
import useEventSalesTicketAccess,{useEventSalesCatalog} from '../hooks/useEventSalesTicketAccess.js'

const brl = value => Number(value).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })
export default function Checkout() {
  const [params] = useSearchParams()
  const navigate = useNavigate()
  const checkoutTarget=params.get('event')+':'+params.get('ticket')
  useLayoutEffect(()=>{window.scrollTo({top:0,left:0,behavior:'instant'})},[checkoutTarget])
  const { events, placeOrder, getQuote, getRemaining, quoteRemote, isLocalDemo, refresh } = useEventStore()
  const { currentUser, startGuest } = useAuth()
  const event = events.find(e => e.id === params.get('event') || e.legacyId === params.get('event'))
  const ticket = event?.ticketTypes.find(t => t.id === params.get('ticket') || t.legacyId === params.get('ticket'))
  const referral=getEventSalesReferral(params)
  const access=useEventSalesTicketAccess(event?.id,isLocalDemo?'':referral)
  const referralCatalog=useEventSalesCatalog(event,access)
  const [serverQuote,setServerQuote] = useState(null)
  const [serverError,setServerError] = useState('')
  const [quoteBusy,setQuoteBusy] = useState(false)
  const [quantity, setQuantity] = useState(ticket?.type==='camarote'?1:Number(params.get('q') || 1))
  const participantCount=ticket?.type==='camarote'?Number(ticket.wristbands||8):quantity
  const [buyer, setBuyer] = useState({ name: currentUser?.guest ? '' : currentUser?.name || '', email: currentUser?.guest ? '' : currentUser?.email || '', cpf: '', phone: '', birthDate: '' })
  const [participants,setParticipants]=useState([]),[participantMode,setParticipantMode]=useState(event?.allowSameCpf===false?'individual':'same'),[participantsSaved,setParticipantsSaved]=useState(false),[ageConfirmed,setAgeConfirmed]=useState(false)
  const [method, setMethod] = useState('pix')
  const [cardEnabled,setCardEnabled]=useState(false)
  useEffect(()=>{if(isLocalDemo)return;let active=true;getPaymentCapabilities().then(data=>{if(active)setCardEnabled(data.cardEnabled===true&&['17.1','17.2'].includes(data.version))});return()=>{active=false}},[isLocalDemo,currentUser])
  const [outcome, setOutcome] = useState('approved')
  const [coupon, setCoupon] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const reservedOrder = useRef(null)
  const participantsDialog=useRef(null),buyerForm=useRef(null),resumePayment=useRef(false)
  const [participantsOpen,setParticipantsOpen]=useState(false)
  useEffect(()=>{
    const element=participantsDialog.current
    if(!element)return
    if(participantsOpen&&!element.open)element.showModal()
    if(!participantsOpen&&element.open)element.close()
    return()=>{if(element.open)element.close()}
  },[participantsOpen])
  useEffect(()=>{
    if(participantsSaved&&resumePayment.current){resumePayment.current=false;setParticipantsOpen(false);buyerForm.current?.requestSubmit()}
  },[participantsSaved])
  const [hasReservation, setHasReservation] = useState(false)
  const soldInPerson=ticket?.soldInPerson===true&&!hasReservation
  const neededCategory=requiredUnitCategory(event,ticket)
  const referralBlocked=!hasReservation&&(access.status!=='ready'||Boolean(ticket&&!neededCategory&&access.blocked.has(ticket.id)))
  const [reservationId,setReservationId]=useState(null)
  const [reservedTotals,setReservedTotals]=useState(null)
  const paymentConfirmed=useCallback(()=>{try{if(currentUser?.id&&event?.id&&ticket?.id)localStorage.removeItem('ingressos_checkout_draft_v1:'+currentUser.id+':'+event.id+':'+ticket.id)}catch{/* optional storage */}refresh?.();navigate('/ingressos',{replace:true,state:{approved:true,approvedOrderId:reservationId}})},[navigate,refresh,currentUser?.id,event?.id,ticket?.id,reservationId])
  const draftKey=currentUser?.id&&event?.id&&ticket?.id?'ingressos_checkout_draft_v1:'+currentUser.id+':'+event.id+':'+ticket.id:null
  const [loadedDraftKey,setLoadedDraftKey]=useState(null)
  useEffect(()=>{
    if(!draftKey)return
    let draft=null
    try{const saved=JSON.parse(localStorage.getItem(draftKey)||'null');if(saved&&saved.version===1&&Date.now()-saved.savedAt<86400000&&saved.savedAt<=Date.now())draft=saved;else localStorage.removeItem(draftKey)}catch{/* Storage can be unavailable. */}
    const text=(value,max=120)=>typeof value==='string'?value.slice(0,max):''
    setBuyer({name:text(draft?.buyer?.name)||(currentUser.guest?'':currentUser.name||''),email:currentUser.guest?text(draft?.buyer?.email,254):currentUser.email||'',cpf:text(draft?.buyer?.cpf,20),phone:text(draft?.buyer?.phone,25),birthDate:text(draft?.buyer?.birthDate,10)})
    setQuantity(ticket.type==='camarote'?1:Number.isInteger(draft?.quantity)&&draft.quantity>=1&&draft.quantity<=10?draft.quantity:Number(params.get('q')||1))
    setCoupon(text(draft?.coupon,120));setParticipants(Array.isArray(draft?.participants)?draft.participants.slice(0,100).map(p=>({name:text(p?.name),cpf:text(p?.cpf,20),birthDate:text(p?.birthDate,10)})):[])
    setParticipantMode(event.allowSameCpf===false?'individual':draft?.participantMode==='individual'?'individual':'same')
    setParticipantsSaved(false);setAgeConfirmed(false);setMethod(draft?.method==='card'?'card':'pix');setLoadedDraftKey(draftKey)
    // Resume the existing order instead of creating another reservation.
    if(typeof draft?.orderId==='string'&&/^[0-9a-f-]{36}$/i.test(draft.orderId)){try{localStorage.setItem(draftKey,JSON.stringify({...draft,orderId:null}))}catch{/* optional storage */}navigate('/ingressos?payment='+encodeURIComponent(draft.orderId),{replace:true})}
  // Restore only when the account/event/ticket changes, never while typing.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  },[draftKey])
  useEffect(()=>{
    if(!draftKey||loadedDraftKey!==draftKey)return
    try{localStorage.setItem(draftKey,JSON.stringify({version:1,savedAt:Date.now(),buyer,quantity,coupon,participants,participantMode,method,orderId:reservationId}))}catch{/* Checkout remains usable without storage. */}
  },[draftKey,loadedDraftKey,buyer,quantity,coupon,participants,participantMode,method,reservationId])
  function clearDraft(){
    try{if(draftKey)localStorage.removeItem(draftKey)}catch{/* optional storage */}
    setBuyer({name:currentUser.guest?'':currentUser.name||'',email:currentUser.guest?'':currentUser.email||'',cpf:'',phone:'',birthDate:''});setCoupon('');setParticipants([]);setParticipantsSaved(false);setAgeConfirmed(false);setQuantity(1);setMethod('pix')
  }
  const pending = useRef(false)
  const idempotencyKey = useRef(crypto.randomUUID())
  const quoteTicketId=ticket?.id
  useEffect(()=>{
    if(isLocalDemo||!quoteTicketId||!currentUser||soldInPerson||referralBlocked)return
    let active=true;setQuoteBusy(true);setServerQuote(null);setServerError('')
    const timer=setTimeout(()=>{quoteRemote(quoteTicketId,quantity,coupon).then(q=>{if(active)setServerQuote({quote:q,checkoutTarget,quantity,coupon})}).catch(err=>{if(active)setServerError(err.message)}).finally(()=>{if(active)setQuoteBusy(false)})},300)
    return()=>{active=false;clearTimeout(timer)}
  },[isLocalDemo,quoteTicketId,quantity,coupon,quoteRemote,currentUser,soldInPerson,checkoutTarget,referralBlocked])
  let totals, quoteError = ''
  try { totals = getQuote(event, ticket, quantity, coupon) } catch (err) { quoteError = err.message }
  const catalogTotal=totals?.total
  const verifiedQuote=serverQuote?.checkoutTarget===checkoutTarget&&serverQuote.quantity===quantity&&serverQuote.coupon===coupon?serverQuote.quote:null
  if(!isLocalDemo){totals=reservedTotals||serverQuote?.quote;quoteError=serverError}
  const measureCheckout=!isLocalDemo&&!hasReservation&&!neededCategory&&!soldInPerson&&!referralBlocked&&event?.published&&!event.archived&&ticket?.active!==false&&!ticket?.retiredForSales
  const checkoutValue=currentUser?loadedDraftKey===draftKey?verifiedQuote?.total:undefined:catalogTotal
  useMetaFunnelView('InitiateCheckout',measureCheckout?ticket?.id:null,checkoutValue,quantity)

  function chooseCheckoutUnit(chosen) {
    if(access.status!=='ready'||access.blocked.has(chosen.id))return
    if(!isLocalDemo&&getRemaining(event,chosen)>0)trackTicketChoice(event,chosen)
    const next=new URLSearchParams(params)
    next.set('ticket',chosen.id)
    next.set('q','1')
    navigate('/checkout?'+next.toString(),{replace:true})
  }

  async function finish(e) {
    e.preventDefault()
    if (pending.current || !totals || soldInPerson || referralBlocked || neededCategory) return
    pending.current = true; setBusy(true); setError('')
    try {
      if(participantCount>1&&!participantsSaved){resumePayment.current=true;setParticipantsOpen(true);return}
      const holders=validateParticipants(event,participantCount,buyer,Array.from({length:participantCount},(_,i)=>participants[i]||(i===0?buyer:{})),participantCount===1?'same':participantMode,ageConfirmed);
      const order = reservedOrder.current || await placeOrder({ eventId: event.id, ticketId: ticket.id, quantity, buyer: {...buyer,participants:holders,participantMode:participantCount===1?'same':participantMode,ageConfirmed,vipListId:params.get('vip')||null}, method, outcome, coupon, campaign: params.get('campaign') || '', source: referral?'event-promoter:'+referral:params.get('ref') || params.get('utm_source') || 'direto', idempotencyKey: idempotencyKey.current })
      if (!isLocalDemo && totals.total > 0) {
        rememberMetaPurchase(order)
        setReservedTotals(totals); reservedOrder.current = order; setHasReservation(true); setReservationId(order)
        return
      }
      try{if(draftKey)localStorage.removeItem(draftKey)}catch{/* optional storage */}
      navigate('/ingressos', { replace: true, state: { approved: true, approvedOrderId: typeof order === 'string'?order:order.id } })
    } catch (err) { setError(err.message) } finally { pending.current = false; setBusy(false) }
  }
  if(referral&&event?.published&&!event.archived&&referralBlocked){
    const eventPath=getEventPublicPath(event)
    const fallback=access.status==='ready'?eventPath+'?'+new URLSearchParams({ep:referral})+'#ingressos':eventPath+'#ingressos'
    if(access.status==='loading')return <main className="empty-page"><p role="status">Consultando os ingressos deste link…</p></main>
    return <main className="empty-page">
      <h1>{access.status==='ready'?'Este ingresso não está disponível pelo link deste promotor.':'Link de divulgação indisponível.'}</h1>
      <Link to={fallback}>Ver outras opções do evento</Link>
    </main>
  }
  if(soldInPerson&&event.published&&!event.archived)return <main className="empty-page"><h1>{ticket.name} já foi vendido presencialmente.</h1><Link to={getEventPublicPath(event)+'#ingressos'}>Ver outras opções do evento</Link></main>
  if(neededCategory&&!hasReservation)return <main className="checkout-wrap"><section><Link to={getEventPublicPath(event)+(referral?'?'+new URLSearchParams({ep:referral})+'#ingressos':'')}>← Voltar ao evento</Link><h1>Escolha o número da sua unidade</h1><p>Antes de preencher seus dados, selecione qual {neededCategory.prefix||neededCategory.name} deseja comprar. Nenhum pagamento foi iniciado.</p><EventSeating event={referralCatalog} openRequest={1} initialCategory={neededCategory.id} getRemaining={getRemaining} local={isLocalDemo} onBuy={chooseCheckoutUnit}/></section></main>
  if(!currentUser)return <main className="auth-wrap"><section className="auth-card"><h1>Como você quer comprar?</h1><p>Continue sem senha ou use sua conta da Ingressos Experiences.</p><p>Na compra rápida, volte a Meus ingressos neste mesmo navegador. Salve o PDF após a confirmação. Para recuperar em outro aparelho, use uma conta com o e-mail da compra confirmado.</p>{error&&<p role="alert">{error}</p>}<button className="checkout-button" disabled={busy} onClick={async()=>{setBusy(true);try{await startGuest()}catch(err){setError(err.message)}finally{setBusy(false)}}}>Compra rápida sem conta</button><Link to={'/login?returnTo='+encodeURIComponent(window.location.pathname+window.location.search)}>Entrar / Criar conta</Link></section></main>
  if (!event?.published || event.archived || !ticket) return <div className="empty-page"><h1>Ingresso indisponível.</h1><Link to="/eventos">Ver eventos</Link></div>
  return <div className="checkout-page"><header className="simple-header"><Link to={getEventPublicPath(event)} className="event-back"><ArrowLeft size={18}/>Voltar</Link><Brand/><Link to={currentUser.guest?'/login?returnTo='+encodeURIComponent(window.location.pathname+window.location.search):'/eventos'}>{currentUser.guest?'Entrar / Criar conta':'Minha conta'}</Link></header><main className="checkout-wrap"><section><span className="section-kicker">CHECKOUT</span><h1>Finalize sua experiência.</h1><CheckoutSeating event={event} ticket={ticket} getRemaining={getRemaining} local={isLocalDemo} locked={hasReservation}/><form ref={buyerForm} className="buyer-form" onSubmit={finish}><h3>Dados do comprador</h3><p>Se sair, seus dados ficam salvos neste navegador por até 24 horas.</p>{!hasReservation&&<button type="button" className="ghost-btn" disabled={busy} onClick={clearDraft}>Limpar dados preenchidos</button>}<div className="form-grid">
    {Object.entries({ name: 'Nome (sobrenome opcional)', cpf: 'CPF', email: 'E-mail para receber os ingressos', phone: 'Telefone com DDD', birthDate: 'Data de nascimento' }).map(([field,label]) => <label key={field}>{label}{field==='birthDate'?<BirthDateInput required disabled={busy||hasReservation} value={buyer.birthDate} onChange={value=>{setBuyer({...buyer,birthDate:value});setParticipantsSaved(false)}}/>:<input required type={ field === 'email' ? 'email' : field === 'phone' ? 'tel' : 'text'} disabled={busy||hasReservation} readOnly={field === 'email' && !currentUser.guest} value={buyer[field]} onChange={e => {setBuyer({ ...buyer, [field]: e.target.value });setParticipantsSaved(false)}}/>}</label>)}
    <label>Quantidade<input type="number" disabled={busy||hasReservation||ticket.type==='camarote'} required min="1" max={ticket.type==='camarote'?1:Math.min(10, getRemaining(event,ticket))} value={quantity} onChange={e=>{setQuantity(Number(e.target.value));setParticipantsSaved(false)}}/></label><label>Cupom de desconto<input disabled={busy||hasReservation} value={coupon} onChange={e=>setCoupon(e.target.value.toUpperCase())}/></label></div>
    {participantCount===1&&needsAgeConfirmation(event)&&<label className="check16"><input type="checkbox" required disabled={busy||hasReservation} checked={ageConfirmed} onChange={e=>setAgeConfirmed(e.target.checked)}/>Confirmo que tenho 18 anos ou mais.</label>}{participantCount>1&&<button type="button" className="ghost-btn" disabled={busy||hasReservation} onClick={()=>setParticipantsOpen(true)}>{participantsSaved?'Revisar participantes':'Completar participantes'}</button>}{ticket.type==='camarote'&&<p>{ticket.name}: compra da unidade inteira com {participantCount} pulseiras. Cada pessoa recebe um QR Code e entra separadamente.</p>}{ticket.type === 'table' && <p>Uma unidade corresponde a uma mesa/camarote. O grupo entra junto usando um único QR Code.</p>}
    {!isLocalDemo&&totals?.total>0&&<div className="payment-options"><button type="button" disabled={hasReservation||busy} className={method==='pix'?'active':''} onClick={()=>setMethod('pix')}><QrCode/>Pix<span>QR Code e copia e cola</span></button><button type="button" disabled={!cardEnabled||hasReservation||busy} className={method==='card'?'active':''} onClick={()=>setMethod('card')}><CreditCard/>Cartão<span>{cardEnabled?'Checkout Mercado Pago':'Ainda indisponível'}</span></button></div>}{isLocalDemo ? <><h3>Forma de pagamento</h3><div className="payment-options"><button type="button" className={method==='pix'?'active':''} onClick={()=>setMethod('pix')}><QrCode/>PIX<span>Simulação</span></button><button type="button" className={method==='card'?'active':''} onClick={()=>setMethod('card')}><CreditCard/>Cartão<span>Simulação sem dados bancários</span></button></div><div className="demo-warning">Modo demonstração: nenhuma cobrança será realizada. Os ingressos são locais deste navegador.</div><label>Resultado da simulação<select value={outcome} onChange={e=>setOutcome(e.target.value)}><option value="approved">Aprovar pagamento</option><option value="declined">Recusar pagamento</option></select></label></> : <p className="demo-warning">Pague com Pix usando QR Code ou copia e cola. O ingresso é liberado após aprovação. {cardEnabled?' Cartão abre o Mercado Pago para pagamento único, sem assinatura.':' Cartão ainda indisponível.'}{totals?.feePayer==='organizer'?' A taxa da plataforma é absorvida pelo organizador.':' A taxa da plataforma aparece separadamente no total.'}</p>}
    {(error || quoteError) && <p role="alert" className="auth-error">{error || quoteError}</p>}<button className="checkout-button" disabled={hasReservation || busy || quoteBusy || !totals}>{busy ? 'Processando...' : isLocalDemo ? 'Confirmar compra simulada' : totals?.total>0 ? 'Continuar para pagamento' : 'Confirmar ingresso gratuito'}</button></form><dialog ref={participantsDialog} className="payment-popup participants-popup" aria-label="Completar participantes" onCancel={()=>{resumePayment.current=false;setParticipantsOpen(false)}}><button type="button" className="ghost-btn" onClick={()=>{resumePayment.current=false;setParticipantsOpen(false)}}>Fechar</button><Participants event={event} quantity={participantCount} buyer={buyer} participants={participants} setParticipants={setParticipants} mode={participantMode} setMode={setParticipantMode} confirmed={ageConfirmed} setConfirmed={setAgeConfirmed} saved={participantsSaved} setSaved={setParticipantsSaved} onError={setError} disabled={busy||hasReservation}/>{error&&<p role="alert" className="auth-error">{error}</p>}</dialog>{reservationId&&<InlinePayment key={reservationId} popup autoStart cardEnabled={cardEnabled} orderId={reservationId} initialMethod={method} onOrder={setReservedTotals} onCancelled={()=>{refresh?.();navigate('/ingressos',{replace:true})}} onConfirmed={paymentConfirmed}/>}</section><aside className="checkout-summary"><img src={event.image} alt={event.title}/><span>{event.category}</span><h2>{event.title}</h2><p>{ticket.name} • {ticket.batch} • {quantity}x</p>{totals && <>{[['Subtotal',totals.subtotal],['Desconto',-totals.discount],['Taxa',totals.fee],['Total',totals.total]].map(([label,value])=><div key={label}><span>{label}</span><strong>{brl(value)}</strong></div>)}</>}</aside></main></div>
}


