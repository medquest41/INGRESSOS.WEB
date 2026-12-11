import {soldOutCelebration,ticketAvailabilityLabel} from '../utils/soldOutCelebration'
import './TicketSoldOut.css'
import {publicTicketRelease} from '../utils/ticketRelease'
import useTicketReleaseClock from '../hooks/useTicketReleaseClock'
import useEventMotion from '../hooks/useEventMotion'
import FestivalLights from '../components/FestivalLights'
import './EventFestival.css'
import TicketJewels from '../components/TicketJewels'
import {requiredUnitCategory} from '../utils/unitSelection'
import {publicTicketOptions,publicTicketOutOfStock,ticketHighlightLabel,isNumberedUnit} from '../utils/ticketPresentation'
import './TicketHighlights.css'
import EventSeating from '../components/EventSeating'
import { eventContactPhone } from '../utils/eventContact'
import { useLayoutEffect, useMemo, useRef, useState } from 'react'
import { Link, useLocation, useNavigate, useParams, useSearchParams } from 'react-router-dom'
import {
  ArrowLeft,
  ArrowRight,
  CalendarDays,
  Check,
  ChevronRight,
  Clock3,
  MapPin,
  Minus,
  Plus,
  Share2,
  ShieldCheck,
  Sparkles,
  Ticket,
  Users,
} from 'lucide-react'
import Brand from '../components/Brand'
import { eventMapsUrl } from '../utils/maps'
import { EventBackdrop } from '../components/EventCinematic'
import Activity, {recordActivity} from '../components/Activity'
import VipPublic from '../components/VipPublic'
import { shareLink, whatsappUrl } from '../utils/experience'
import { loginPath } from '../utils/authReturn'
import { calculateFees } from '../utils/fees'
import AttractionList from '../components/AttractionList'
import { useEventStore } from '../store/EventStore'
import { getEventPublicPath, matchesEventRoute } from '../utils/eventSlug'
import { useAuth } from '../store/AuthStore'
import { canManage } from '../utils/commerce'
import {trackMeta} from '../services/metaPixel.js'
import {getEventSalesReferral,isEventSalesLanding} from '../services/eventSalesPromoters'
import {trackTicketChoice} from '../utils/metaFunnel.js'
import useMetaFunnelView from '../hooks/useMetaFunnelView.js'
import useEventSalesTicketAccess,{useEventSalesCatalog} from '../hooks/useEventSalesTicketAccess.js'

const brl = (v) => v.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })

export default function Evento() {
  const routeParams = useParams()
  const eventKey = routeParams.eventKey ?? routeParams.id ?? routeParams.slug ?? ''
  const {hash,key:locationKey}=useLocation()
  const navigate = useNavigate()
  const [searchParams] = useSearchParams()
  const { events, getRemaining, isLocalDemo, refresh } = useEventStore()
  const { currentUser, organizations=[] } = useAuth()

  const fullEvent = useMemo(
    () => events.find((item) => matchesEventRoute(item, eventKey)),
    [events, eventKey],
  )
  const referral=getEventSalesReferral(searchParams)
  const access=useEventSalesTicketAccess(fullEvent?.id,isLocalDemo?'':referral)
  const event=useEventSalesCatalog(fullEvent,access)

  const {root:motionRoot,enabled:motionEnabled,paused:motionPaused,reduced:motionReduced,toggle:toggleMotion}=useEventMotion(event?.id)
  const [selectedTicketId, setSelectedTicketId] = useState(null)
  const selectedTicket=event?.ticketTypes.find(ticket=>ticket.id===selectedTicketId)
  const [quantity, setQuantity] = useState(1)
  const [copied, setCopied] = useState(false)
  const [seatingRequest,setSeatingRequest]=useState(0)
  const [seatingCategory,setSeatingCategory]=useState(null)
  const releaseNow=useTicketReleaseClock(event,refresh)
  const preview = searchParams.get('preview') === '1' && canManage(currentUser, event)
  const trackVisit=!isLocalDemo&&!preview&&event?.published&&!event.archived
  useMetaFunnelView('ViewContent',trackVisit?event.id:null)
  const salesLanding=isEventSalesLanding(hash,searchParams)
  const salesEventId=salesLanding&&event?.published&&!event.archived?event.id:null
  const ticketSection=useRef(null)
  useLayoutEffect(()=>{
    if(salesEventId)ticketSection.current?.scrollIntoView({block:'start',behavior:'instant'})
  },[salesEventId,locationKey])

  if (!event || ((!event.published || event.archived) && !preview)) {
    return (
      <div className="event-not-found">
        <Ticket size={42} />
        <h1>Evento não encontrado.</h1>
        <Link to="/eventos">Ver eventos disponíveis <ArrowRight size={18} /></Link>
      </div>
    )
  }

  const subtotal = selectedTicket ? selectedTicket.price * quantity : 0
  const { fee, total } = calculateFees(subtotal, 0, event.feeRate ?? 0.1, event.feePayer || 'buyer')
  const ticketOptions = publicTicketOptions(event).map(ticket => {
    const category = requiredUnitCategory(event, ticket)
    const release = publicTicketRelease(fullEvent, ticket, releaseNow)
    const soldOut = soldOutCelebration(fullEvent, ticket)
    const depleted = Boolean(soldOut) || publicTicketOutOfStock(event, ticket, category, getRemaining)
    return { ticket, category, release, soldOut, depleted }
  }).sort((a, b) => Number(a.depleted) - Number(b.depleted))

  function choose(ticket) {
    const category=requiredUnitCategory(event,ticket);if(category){setSeatingCategory(category.id);setSeatingRequest(n=>n+1);return}
    if(trackVisit&&ticket.id!==selectedTicketId&&getRemaining(event,ticket)>0)trackTicketChoice(event,ticket)
    setSelectedTicketId(ticket.id)
    setQuantity(1)
  }

  function trackVipSelection(ticketId) {
    const ticket=event.ticketTypes.find(option=>option.id===ticketId)
    if(trackVisit&&ticket&&!requiredUnitCategory(event,ticket)&&getRemaining(event,ticket)>0)trackTicketChoice(event,ticket)
  }

  function checkout(chosen=selectedTicket) {
    if (!chosen?.id || chosen.soldInPerson || access.status!=='ready' || access.blocked.has(chosen.id)) return
    const category=requiredUnitCategory(event,chosen);if(category){setSeatingCategory(category.id);setSeatingRequest(n=>n+1);return}
    const params = new URLSearchParams({ event: event.id, ticket: chosen.id, q: String(chosen.type==='camarote'?1:quantity) })
    const source = searchParams.get('ref') || searchParams.get('utm_source')
    if (source) params.set('ref', source)
    if (referral) params.set('ep',referral)
    if (searchParams.get('campaign')) params.set('campaign',searchParams.get('campaign'))

    recordActivity(event.id,'checkout');navigate(`/checkout?${params}`)
  }

  async function shareEvent() {
    const publicUrl = `${window.location.origin}${getEventPublicPath(event)}`
    try {
      await navigator.clipboard.writeText(publicUrl)
      setCopied(true)
      window.setTimeout(() => setCopied(false), 1800)
    } catch {
      window.prompt('Copie o link do evento:', publicUrl)
    }
  }

  return (
    <div ref={motionRoot} className="event-page event-festival" data-motion-paused={!motionEnabled}>
      <header className="event-page-header">
        <Link to="/eventos" className="event-back"><ArrowLeft size={18} />Eventos</Link>
        <Brand />
        {(!currentUser || currentUser.guest) && <Link className="login-button" to={loginPath(getEventPublicPath(event) + (searchParams.size ? '?' + searchParams.toString() : ''))}>Entrar</Link>}
        <button className="event-share" onClick={shareEvent}><Share2 size={17} />{copied ? 'Link copiado' : 'Copiar link'}</button>
      </header>

      {preview && <div className="preview-banner">MODO DE VISUALIZAÇÃO DO ADMIN • ESTE EVENTO PODE NÃO ESTAR PUBLICADO</div>}

      <section className="event-hero"><FestivalLights/>
        <div className="event-hero-image"><img src={event.image} alt={event.title} /></div>
        <div className="event-hero-overlay" />
        <div className="event-hero-glow" />
        <div className="event-hero-content">
          <div className="event-status"><i />{event.archived ? 'Arquivado' : event.salesStatus}</div>
          <span className="event-hero-category">{event.category}</span>
          <h1>{event.title}</h1>
          <div className="event-hero-info">
            <span><CalendarDays /><strong>{event.date}</strong></span>
            <span><Clock3 /><strong>{event.time}</strong></span>
            <span><MapPin /><strong>{event.location}</strong></span>
          </div>
          <a href="#ingressos" className="primary-cta">Comprar ingresso <ArrowRight size={19} /></a>
        </div>
      </section>

      <EventBackdrop event={event} />
      <main className="event-main">
        <section className="ticket-section" id="ingressos" ref={ticketSection}>
          <div className="festival-motion-control"><button type="button" className="ghost-btn" aria-pressed={motionPaused||motionReduced} disabled={motionReduced} onClick={toggleMotion}>{motionReduced?'Animações reduzidas pelo aparelho':motionPaused?'Ativar efeitos visuais':'Reduzir efeitos visuais'}</button></div>
          <div className="ticket-section-title">
            <div><span className="section-kicker">ESCOLHA SUA EXPERIÊNCIA</span><h2>Ingressos disponíveis.</h2></div>
            <div className="ticket-security"><ShieldCheck size={19} /><span>Compra segura<small>Ingresso digital protegido</small></span></div>
          </div>

          <div className="purchase-layout">
            <div className="ticket-options">{event.ticketTypes?.some(t=>isNumberedUnit(t)&&!t.retiredForSales)&&<button type="button" className="ticket-option" onClick={()=>{setSeatingCategory(null);setSeatingRequest(n=>n+1)}}>Escolher unidade por categoria e número</button>}
              {referral&&access.status==='loading'&&<p role="status">Consultando os ingressos deste link…</p>}
              {referral&&(access.status==='unavailable'||access.status==='error')&&<p role="alert">Não foi possível usar este link de divulgação. <Link to={getEventPublicPath(event)+'#ingressos'}>Ver vendas do evento</Link></p>}
              {referral&&access.status==='ready'&&event.ticketTypes.length===0&&<p>Este link ainda não tem ingressos disponíveis. <Link to={getEventPublicPath(event)+'#ingressos'}>Ver vendas do evento</Link></p>}
              {ticketOptions.map(({ticket,category,release,soldOut}) => {
                const selected = selectedTicket?.id === ticket.id
                const remaining = category ? null : getRemaining(event, ticket)
                return (
                  <button key={ticket.id} data-highlight={ticket.highlight||undefined} disabled={!!soldOut||!!release||(!category&&!remaining) || !event.published || event.archived} className={`ticket-option ${selected ? 'selected' : ''} ${ticketHighlightLabel(ticket)?'ticket-highlighted':''} ${release?'ticket-upcoming':''} ${soldOut?'ticket-sold-out':''}`} onClick={() => choose(ticket)}>
                    {!soldOut&&ticket.highlight!=='soldout'&&ticketHighlightLabel(ticket)&&<span className="ticket-highlight-ribbon">{ticketHighlightLabel(ticket)}</span>}
                    {soldOut&&<div className="sold-out-celebration"><span className="sold-out-confetti" aria-hidden="true">✦ · ✧ · ✦</span><strong>ESGOTADO</strong>{soldOut.daysLabel&&<span>{soldOut.daysLabel}</span>}<small>Obrigado por fazer parte dessa história!</small></div>}
                    <TicketJewels/><div className="ticket-option-main">
                      <div className="ticket-option-icon">{ticket.type === 'table' ? <Users /> : <Ticket />}</div>
                      <div><span>{ticket.batch}</span><h3>{ticket.name}</h3>{release&&<div className="ticket-release-note"><CalendarDays size={20} aria-hidden="true"/><div><strong>Vendas abrem em</strong><time dateTime={release.iso}>{release.label}</time><small>Horário de Brasília{ticket.sequential?' • Depende também dos lotes anteriores':''}</small></div></div>}{ticket.sector&&<p className="ticket-sector-label">Setor: {ticket.sector}</p>}<p>{ticket.description}</p>{category?<p>Escolha o número no mapa ou na lista antes de continuar. O valor e os ingressos inclusos são os da unidade selecionada.</p>:ticket.type==='individual'&&<p>Uma unidade gera 1 ingresso com QR Code individual.</p>}{ticket.type==='camarote'&&<p>{ticket.reservationKind==='group'?'Grupo completo':ticket.reservationKind==='table'?'Mesa inteira':'Unidade inteira'} • {ticket.wristbands||8} ingressos individuais</p>}</div>
                    </div>
                    <div className="ticket-option-price">{category?<><strong>{release?'Em breve':'Escolher número'}</strong><span>{release?'Abertura programada':'Ver unidades disponíveis'}</span></>:<><small>A partir de</small><strong>{brl(ticket.price)}</strong><span>{release?'Abertura programada':ticketAvailabilityLabel(ticket,remaining,releaseNow)}</span></>}</div>
                    <div className="ticket-selected-check"><Check size={17} /></div>
                  </button>
                )
              })}
            </div>

            <aside className={`purchase-summary ${selectedTicket ? 'active' : ''}`}>
              {!selectedTicket ? (
                <div className="empty-summary"><div><Ticket /></div><h3>Escolha seu ingresso</h3><p>Selecione uma opção ao lado para visualizar o resumo da sua compra.</p></div>
              ) : (
                <>
                  <div className="summary-header"><span>SEU PEDIDO</span><small>Reserva ainda não confirmada</small></div>
                  <div className="summary-event"><img src={event.image} alt={event.title} /><div><strong>{event.title}</strong><span>{event.date} • {event.time}</span></div></div>
                  <div className="summary-ticket"><div><small>INGRESSO</small><strong>{selectedTicket.name}</strong><span>{selectedTicket.batch}</span></div><strong>{brl(selectedTicket.price)}</strong></div>
                  {selectedTicket.type !== 'table' && selectedTicket.type !== 'camarote' && (
                    <div className="quantity-row"><span>Quantidade</span><div className="quantity-control"><button onClick={() => setQuantity((q) => Math.max(1, q - 1))}><Minus size={16} /></button><strong>{quantity}</strong><button onClick={() => setQuantity((q) => Math.min(10, selectedTicket.available, q + 1))}><Plus size={16} /></button></div></div>
                  )}
                  <div className="summary-values"><div><span>Subtotal</span><strong>{brl(subtotal)}</strong></div><div><span>Taxa de serviço</span><strong>{brl(fee)}</strong></div></div>
                  <div className="summary-total"><span>Total</span><strong>{brl(total)}</strong></div>
                  <button className="checkout-button" disabled={selectedTicket.soldInPerson===true} onClick={()=>checkout()}>{selectedTicket.soldInPerson?'Vendido presencialmente':'Continuar para checkout'} <ArrowRight size={19} /></button>
                  <div className="summary-security"><ShieldCheck size={16} />Ambiente seguro e ingresso protegido.</div>
                </>
              )}
            </aside>
          </div>
        </section>
        <AttractionList value={event.attractions} allowDemo={isLocalDemo}/>

        <section className="event-information">
          <div className="event-about">
            <span className="section-kicker"><Sparkles size={14} />SOBRE O EVENTO</span>
            <h2>Uma experiência criada para ser lembrada.</h2>
            <p>{event.description}</p>
            <div className="event-highlights">
              {(event.highlights || []).map((highlight) => <div key={highlight}><Check size={16} />{highlight}</div>)}
            </div>
          </div>
          <aside className="event-location-card">
            <span className="location-icon"><MapPin /></span>
            <small>LOCAL DO EVENTO</small>
            <h3>{event.location}</h3>
            <p>{event.address}</p>
            <p>{event.city}</p>
            <a href={eventMapsUrl(event)} target="_blank" rel="noreferrer">Ver localização <ChevronRight size={18} /></a>
          </aside>
        </section>

        <section className="admin-panel"><h2>Esse rolê está ativo ✨</h2><Activity event={event} full/><p>Classificação: {event.ageRating||'Livre'}{event.requireDocument?' • Documento obrigatório na entrada':''}</p><p>{event.rules}</p><button className="primary-small" onClick={()=>{recordActivity(event.id,'share');shareLink(event.title,window.location.origin+getEventPublicPath(event))}}>Chamar amigos</button><Link className="ghost-btn" to={'/organizador/'+encodeURIComponent(event.organizerId)}>Mais deste organizador</Link>{eventContactPhone(event,organizations)&&<a className="primary-small" onClick={()=>{if(trackVisit)trackMeta('Contact',{content_ids:[String(event.id)],content_type:'product'})}} href={whatsappUrl(event.whatsappMessage||'Oi! Tenho interesse no evento '+event.title+'. Pode me ajudar?',eventContactPhone(event,organizations))} target="_blank" rel="noreferrer">Falar com o organizador no WhatsApp</a>}</section>
        <VipPublic event={event} onPaidSelection={trackVipSelection}/>
        <EventSeating initialCategory={seatingCategory} openRequest={seatingRequest} event={event} getRemaining={getRemaining} onSelect={choose} onBuy={checkout} selectedId={selectedTicket?.id} local={isLocalDemo}/>
      </main>

      <footer className="event-footer-page"><Brand /><Link to="/eventos">Ver todos os eventos</Link><span>© 2026 • Todos os direitos reservados</span></footer>
    </div>
  )
}
