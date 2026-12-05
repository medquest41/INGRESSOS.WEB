import {orderFilterStatus,orderReportDetail,matchesOrderStatus,orderDetailLabels} from '../utils/orderReport'
import LocalSaleForm from '../components/LocalSaleForm'
import TicketEditorTools from '../components/TicketEditorTools'
import {isExclusiveSaleUnit,searchText} from '../utils/unitSelection'
import {eventSaveError,focusEditorError,clearEditorFieldError} from '../utils/eventSaveError'
import EditorSection from '../components/EditorSection'
import {editTicketDraft} from '../utils/groupUpgrade'
import {applyTableQuantities,configureNumberedTables} from '../utils/numberedTables'
import {validateTicketDrafts} from '../utils/reservedUnits'
import { eventAdminRole } from '../utils/eventAccess'
import EventSalesPromoters from '../components/EventSalesPromoters'
import VenueMapEditor from '../components/VenueMapEditor'
import { venueMapUrl } from '../utils/venueMap'
import { normalizeEventWhatsapp } from '../utils/eventContact'
import './EventValidation.css'
import PromoterAccountCard from '../components/PromoterAccountCard'
import SalesCleanup from '../components/SalesCleanup'
import EventCheckinTeam from '../components/EventCheckinTeam'
import { useMemo, useRef, useState } from 'react'
import { Link, useParams, useNavigate, useSearchParams } from 'react-router-dom'
import {
  Archive,
  ArrowLeft,
  Building2,
  CalendarDays,
  CheckCircle2,
  Copy,
  Eye,
  EyeOff,
  Files,
  LayoutDashboard,
  LogOut,
  Pencil,
  Plus,
  RefreshCw,
  Save,
  ScanLine,
  ShieldCheck,
  Ticket,
  Trash2,
  UserCog,
  XCircle,
} from 'lucide-react'
import Brand from '../components/Brand'
import { normalizeMapsUrl } from '../utils/maps'
import ExperienceEditor from '../components/ExperienceEditor'
import VipPanel from '../components/VipPanel'
import EventAdminContext from '../components/EventAdminContext'
import EventOrderList from '../components/EventOrderList'
import { matchesBuyerSearch } from '../utils/buyerSearch'
import AdminOperations from '../components/AdminOperations'
import AdminAccounts from '../components/AdminAccounts'
import AdminCustomersByEvent from '../components/AdminCustomersByEvent'
import CameraScanner from '../components/CameraScanner'
import OrganizationManager from '../components/OrganizationManager'
import EventOrganizerField from '../components/EventOrganizerField'
import EventFeeSettings from '../components/EventFeeSettings'
import TicketBatchEditor from '../components/TicketBatchEditor'
import EventImageField from '../components/EventImageField'
import AttractionEditor from '../components/AttractionEditor'
import { normalizeAttractions, prepareAttractions } from '../utils/attractions'
import LocalDataImport from '../components/LocalDataImport'
import { approved } from '../utils/commerce'
import { useEventStore } from '../store/EventStore'
import { PRIMARY_ADMIN_EMAIL, useAuth } from '../store/AuthStore'
import { getEventPublicPath, slugifyEventTitle } from '../utils/eventSlug'

function blankEvent(user) {
  return {
    id: String(Date.now()),
    slug: '',
    published: false,
    archived: false,
    organizerId: user?.role === 'organizador' ? user.organizerId : 'org-main',
    organizerName: user?.role === 'organizador' ? user.organizerName : 'Organização principal',
    title: '',
    category: 'FESTA',
    shortDate: '01 JAN',
    date: '1 de janeiro de 2027',
    time: '22:00',
    location: '',
    address: '',
    city: '',
    mapsUrl: '',
    price: 0,
    badge: 'NOVO',
    salesStatus: 'Vendas abertas',
    image: 'https://images.unsplash.com/photo-1492684223066-81342ee5ff30?auto=format&fit=crop&w=1800&q=90',
    description: '',
    attractions: [],
    highlights: ['Estrutura premium'],
    feeRate: 0.1,
    feeEditableByOrganizer: false,
    ticketTypes: [],
  }
}

function clone(value) {
  return JSON.parse(JSON.stringify(value))
}

function brl(value) {
  return Number(value || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })
}

function formatCpf(value) {
  const digits = String(value || '').replace(/\D/g, '')
  if (digits.length !== 11) return value || ''
  return `${digits.slice(0,3)}.${digits.slice(3,6)}.${digits.slice(6,9)}-${digits.slice(9)}`
}

export default function Admin() {
  const { events, orders, saveEvent, deleteEvent, cancelOrder, markTicketUsed, getRemaining, setUnitSoldInPerson, summary = [], checkins = [] } = useEventStore()
  const {
    currentUser,
    users,
    roleLabels,
    logout,
    isLocalDemo, organizations = [],
  } = useAuth()

  const { eventKey, section } = useParams()
  const navigate = useNavigate()
  const [searchParams, setSearchParams] = useSearchParams()
  const orderStatus=orderFilterStatus(searchParams.get('status'))
  const orderSearch=searchParams.get('q')||''
  const reportDetail=orderReportDetail(searchParams.get('detail'))
  function changeOrderQuery(key,value){setSearchParams(previous=>{const next=new URLSearchParams(previous);if(value)next.set(key,value);else next.delete(key);return next},{replace:true})}
  const setOrderStatus=value=>changeOrderQuery('status',value)
  const setOrderSearch=value=>changeOrderQuery('q',value)
  function clearOrderFilters(){setSearchParams(previous=>{const next=new URLSearchParams(previous);['status','detail','q'].forEach(key=>next.delete(key));return next})}
  const eventId = eventKey || searchParams.get('event') || ''
  const requestedTab = eventKey ? section : searchParams.get('tab')
  const role = eventAdminRole(currentUser, events.find(event => String(event.id) === eventId), summary, requestedTab)
  const canManageEvents = ['admin', 'organizador'].includes(role)
  const canSeeOrders = ['admin', 'organizador', 'financeiro'].includes(role)
  const canCheckin = ['admin', 'organizador', 'checkin'].includes(role)
  const isPrimaryAdmin = role === 'admin' && String(currentUser.email || '').toLowerCase() === PRIMARY_ADMIN_EMAIL
  const canManageTeam = isPrimaryAdmin
  const defaultTab = role === 'checkin' ? 'checkin' : role === 'financeiro' ? 'orders' : 'dashboard'


  const tab = role === 'checkin' ? 'checkin' : ['dashboard','events','orders','checkin','team','event_team','event_promoters','customers','finance','reports','history','coupons','fees','local_sale'].includes(requestedTab) ? requestedTab : defaultTab
  function setTab(next) {
    if (eventKey && next !== 'team') navigate('/admin/evento/' + encodeURIComponent(eventKey) + '/' + next)
    else setSearchParams(previous => { const params = new URLSearchParams(previous);params.set('tab',next);return params })
    if (eventKey && next === 'team') navigate('/admin?tab=team')
  }
  function selectEvent(id) {
    setSearchParams(previous => { const params=new URLSearchParams(previous);if(id)params.set('event',id);else params.delete('event');return params })
    setScanResult(null)
  }
  const [editing, setEditing] = useState(null)
  const persistedUnits=events.find(event=>event.id===editing?.id)?.ticketTypes||[]
  const markableUnitIds=new Set(persistedUnits.filter(isExclusiveSaleUnit).map(ticket=>ticket.id))
  const [saveError,setSaveError]=useState('')
  const [ticketSearch,setTicketSearch]=useState('')
  const [newTicketId,setNewTicketId]=useState(null)
  function showSaveError(message,selector){
    setTicketSearch('')
    const friendly=eventSaveError(message,editing?.ticketTypes)
    setSaveError(friendly.message)
    requestAnimationFrame(()=>focusEditorError(friendly.message,selector||friendly.selector))
  }
  const [uploadingHero, setUploadingImage] = useState(false)
  const [uploadingAttractions, setUploadingAttractions] = useState(false)
  const [uploadingVenueMap,setUploadingVenueMap]=useState(false)
  const uploadingImage = uploadingHero || uploadingAttractions || uploadingVenueMap
  const [scan, setScan] = useState('')
  const [scanFeedback, setScanFeedback] = useState(null)
  const scanResult = scanFeedback?.eventId === eventId ? scanFeedback.status : null
  const scanLock=useRef(false)
  const [scanBusy,setScanBusy]=useState(false)
  function setScanResult(status) { setScanFeedback(status ? { eventId, status } : null) }
  const [copiedId, setCopiedId] = useState(null)

  const organizerOptions = useMemo(() => {
    const map = new Map()
    if(isLocalDemo) map.set('org-main', 'Organização principal')
    organizations.forEach(org=>map.set(org.id,org.name))
    users.forEach((user) => {
      if (user.organizerId) map.set(user.organizerId, user.organizerName || user.name)
    })
    events.forEach((event) => {
      if (event.organizerId) map.set(event.organizerId, event.organizerName || 'Organizador')
    })
    return Array.from(map, ([id, name]) => ({ id, name }))
  }, [users, events, organizations, isLocalDemo])

  const availableEvents = useMemo(() => {
    if (role === 'admin') return events
    if (role === 'checkin' && !isLocalDemo) return events.filter(event => summary.some(item => item.event_id === event.id))
    return events.filter(event => event.organizerId === currentUser.organizerId || (requestedTab === 'checkin' && summary.some(item => item.event_id === event.id)))
  }, [events, role, currentUser.organizerId, isLocalDemo, summary, requestedTab])
  const selectedEvent = availableEvents.find(event => String(event.id) === eventId)
  const visibleEvents = useMemo(() => availableEvents.filter(event => !eventId || String(event.id) === eventId), [availableEvents,eventId])
  const scopedSummary = summary.filter(item => !eventId || String(item.event_id) === eventId)
  const scopedCheckins = checkins.filter(item => !eventId || String(item.event_id) === eventId)

  const visibleEventIds = useMemo(
    () => new Set(visibleEvents.map((event) => String(event.id))),
    [visibleEvents],
  )

  const visibleOrders = useMemo(() => {
    return orders.filter(order => visibleEventIds.has(String(order.eventId)))
  }, [orders, visibleEventIds])

  const revenue = useMemo(() => visibleOrders.filter(approved).reduce((sum, order) => sum + Number(order.total || 0), 0), [visibleOrders])
  const sold = useMemo(() => visibleOrders.filter(approved).reduce((sum, order) => sum + Number(order.quantity || 0), 0), [visibleOrders])
  const activeEvents = useMemo(() => visibleEvents.filter((event) => !event.archived), [visibleEvents])

  function goTab(next) {
    setTab(next)
    setEditing(null)
    setScanResult(null)
  }

  function startNew() {
    if (!canManageEvents) return
    setSaveError('')
    setEditing(blankEvent(currentUser))
    if (eventKey) navigate('/admin?tab=events')
    else setTab('events')
  }

  function editEvent(event) {
    if (!canManageEvents) return
    setSaveError('')
    setEditing(clone(event))
    setTab('events')
    window.scrollTo({ top: 0, behavior: 'auto' })
  }

  function showEventManagement() {
    window.scrollTo({ top: 0, behavior: 'auto' })
  }

  function updateTicket(index, field, value) {
    setEditing(current=>editTicketDraft(current,index,field,value,{originalTickets:events.find(event=>event.id===current.id)?.ticketTypes||[],orders}))
  }

  async function updateInPersonSale(eventId, ticketId, nextSoldInPerson) {
    const soldInPerson=await setUnitSoldInPerson(eventId,ticketId,nextSoldInPerson)
    setEditing(current=>current?.id===eventId?{
      ...current,
      ticketTypes:current.ticketTypes.map(ticket=>ticket.id===ticketId?{...ticket,soldInPerson}:ticket),
    }:current)
    return soldInPerson
  }

  function addTicket() {
    const id=crypto.randomUUID()
    setTicketSearch('')
    setNewTicketId(id)
    setEditing(current=>({
      ...current,
      ticketTypes: [        {
          id,
          name: '',
          batch: '',
          description: '',
          price: '',
          available: '',
          type: 'individual',
        },
        ...current.ticketTypes,
      ],
    }))
  }

  function removeTicket(index) {
    setEditing({ ...editing, ticketTypes: editing.ticketTypes.filter((_, itemIndex) => itemIndex !== index) })
  }

  function configureTables(ticketId,options){
    const result=configureNumberedTables(editing,ticketId,options)
    setTicketSearch('')
    setEditing(result.event)
    setNewTicketId(result.parentId)
  }

  async function save() {
    if (!canManageEvents || !editing || uploadingImage) return
    if (!isLocalDemo && role === 'admin' && (!editing.organizerId || editing.organizerId === 'org-main')) {
      showSaveError('Selecione ou cadastre o organizador responsável antes de salvar.', '.event-organizer-field select')
      return
    }

    setSaveError('')
    let draft
    try{draft=applyTableQuantities(editing);if(draft!==editing)setEditing(draft)}catch(error){showSaveError(error.message,`.ticket-batch-editor[data-ticket-index="${error.ticketIndex}"] [data-field="${error.field}"]`);return}
    for(const [key,label] of [['title','nome do evento'],['date','data do evento'],['time','horário'],['location','local'],['address','endereço'],['city','cidade/UF']]){
      if(!String(draft[key]||'').trim()){showSaveError('Preencha o campo '+label+' antes de salvar.', '#event-'+key);return}
    }
    try{validateTicketDrafts(draft.ticketTypes)}catch(error){showSaveError(error.message,error.field?`.ticket-batch-editor[data-ticket-index="${error.ticketIndex}"] [data-field="${error.field}"]`:undefined);return}
    let whatsapp
    try{whatsapp=normalizeEventWhatsapp(draft.whatsapp)}catch(error){showSaveError(error.message,'#event-whatsapp');return}
    const minimumPrice = draft.ticketTypes.length
      ? Math.min(...draft.ticketTypes.map((ticket) => Number(ticket.price) || 0))
      : 0

    const enforcedOrganizer = role === 'organizador'
      ? { organizerId: currentUser.organizerId, organizerName: currentUser.organizerName }
      : {}

    let venueMapImage
    try{venueMapImage=venueMapUrl(draft.venueMapImage,{local:isLocalDemo})}catch(error){showSaveError(error.message);return}
    let mapsUrl
    try { mapsUrl = normalizeMapsUrl(draft.mapsUrl) }
    catch (error) { showSaveError(error.message,'#event-maps'); return }

    try { await saveEvent({
      ...draft,
      ...enforcedOrganizer,
      slug: draft.slug?.trim() || slugifyEventTitle(draft.title),
      archived: Boolean(draft.archived),
      attractions: prepareAttractions(draft.attractions, isLocalDemo),
      mapsUrl,
      venueMapImage,
      whatsapp,
      price: minimumPrice,
    })
    setEditing(null) } catch (err) { showSaveError(err.message) }
  }

  async function duplicateEvent(event) {
    if (!canManageEvents) return
    const id = String(Date.now())
    const duplicated = clone(event)
    duplicated.id = id
    delete duplicated.legacyId
    duplicated.title = `${event.title} - Cópia`
    duplicated.slug = `${slugifyEventTitle(event.title)}-copia-${id.slice(-4)}`
    duplicated.published = false
    duplicated.archived = false
    duplicated.badge = 'CÓPIA'
    duplicated.ticketTypes = (duplicated.ticketTypes || []).map((ticket, index) => ({
      ...ticket,
      id: `${ticket.id || 'ing'}-${id}-${index}`, legacyId: undefined, soldInPerson: false,
    }))
    try { await saveEvent(duplicated); setEditing(isLocalDemo?duplicated:null) } catch (err) { window.alert(err.message) }
  }

  async function togglePublished(event) {
    if (!canManageEvents) return
    try { await saveEvent({ ...event, published: !event.published, archived: false }) } catch (err) { window.alert(err.message) }
  }

  async function archiveEvent(event) {
    if (!canManageEvents) return
    try { await saveEvent({ ...event, published: false, archived: true }) } catch (err) { window.alert(err.message) }
  }

  async function restoreEvent(event) {
    if (!canManageEvents) return
    try { await saveEvent({ ...event, archived: false }) } catch (err) { window.alert(err.message) }
  }

  async function removeEventPermanently(event) {
    if (!canManageEvents || !deleteEvent) return
    const typed = window.prompt(`Para excluir "${event.title}", digite exatamente o nome do evento.\n\nEventos com pedidos ou histórico de vendas não serão apagados; o sistema vai bloquear a exclusão.`)
    if (typed !== event.title) return
    try {
      await deleteEvent(event.id)
      if (String(event.id) === String(eventId)) navigate('/admin?tab=events')
    } catch (err) { window.alert(err.message) }
  }

  async function copyPublicLink(event) {
    const url = `${window.location.origin}${getEventPublicPath(event)}`
    try {
      await navigator.clipboard.writeText(url)
      setCopiedId(event.id)
      window.setTimeout(() => setCopiedId(null), 1800)
    } catch {
      window.prompt('Copie o link público do evento:', url)
    }
  }

  async function doScan(code = scan) {
    if (!canCheckin || scanLock.current) return
    if (!selectedEvent) {setScanFeedback({eventId,status:'error',message:'Selecione o evento antes de validar.'});return}
    scanLock.current=true;setScanBusy(true);setScanFeedback(null)
    try {
      const result = await markTicketUsed(String(code).trim(), selectedEvent.id)
      const status = result.wrongEvent ? 'wrong_event' : result.forbidden ? 'forbidden' : !result.found ? 'invalid' : result.cancelled ? 'cancelled' : result.alreadyUsed ? 'used' : 'valid'
      setScanFeedback({ eventId, status, ...result })
    } catch {setScanFeedback({eventId,status:'error',message:'Não foi possível consultar o ingresso. Nenhuma entrada foi confirmada nesta tela. Verifique a conexão e tente novamente.'})}
    finally {scanLock.current=false;setScanBusy(false)}
  }

  function eventStatus(event) {
    if (event.archived) return { label: 'Arquivado', className: 'status-archived' }
    if (event.published) return { label: 'Publicado', className: 'status-on' }
    return { label: 'Oculto', className: 'status-off' }
  }


  if (eventKey && !selectedEvent) return <main className="empty-page"><h1>Evento não disponível</h1><p>Este evento não existe ou não está autorizado para sua conta.</p><Link to="/admin?tab=events">Voltar ao painel</Link></main>
  return (
    <div className="admin-page">
      <aside className="admin-sidebar">
        <Brand compact />

        <div className="admin-user-mini">
          <div>{currentUser.name.slice(0, 1).toUpperCase()}</div>
          <span><strong>{currentUser.name}</strong><small>{roleLabels[role]}</small></span>
        </div>

        <nav>{role==='organizador'&&<Link className="promoter-nav-highlight" to="/promotores">✦ Meus ganhos de promotor</Link>}{isPrimaryAdmin&&<><Link to="/preferencias-legais">Termos e aceites</Link><Link className="promoter-nav-highlight" to="/admin/promotores"><span>✦ Ganhos dos promotores</span><small>Comissões, aprovações e pagamentos</small></Link></>}
          {role !== 'checkin' && <button className={tab === 'dashboard' ? 'active' : ''} onClick={() => goTab('dashboard')}><LayoutDashboard />Dashboard</button>}
          {canManageEvents && <button className={tab === 'events' ? 'active' : ''} onClick={() => goTab('events')}><CalendarDays />Eventos</button>}
          {canSeeOrders && <button className={tab === 'orders' ? 'active' : ''} onClick={() => goTab('orders')}><Ticket />Pedidos</button>}
          {canCheckin && <button className={tab === 'checkin' ? 'active' : ''} onClick={() => goTab('checkin')}><ScanLine />Check-in</button>}
          {canManageTeam && <button className={tab === 'team' ? 'active' : ''} onClick={() => goTab('team')}><UserCog />Contas</button>}
          {canSeeOrders && (role==='financeiro'?['finance','reports','history']:['customers','finance','reports','history']).map(key=><button key={key} className={tab===key?'active':''} onClick={()=>goTab(key)}><LayoutDashboard/>{{customers:'Clientes',finance:'Financeiro',reports:'Relatórios',history:'Histórico'}[key]}</button>)}
          {canManageEvents && <button className={tab==='coupons'?'active':''} onClick={()=>goTab('coupons')}><Ticket/>Cupons</button>}
        </nav>

        <div className="admin-sidebar-bottom">
          <Link to="/" className="admin-back"><ArrowLeft />Ver site</Link>
          <button className="admin-logout" onClick={logout}><LogOut />Sair</button>
        </div>
      </aside>

      <main className="admin-main">
        {!editing && tab !== 'team' && <EventAdminContext event={selectedEvent} eventId={eventId} events={availableEvents} eventPage={Boolean(eventKey)} tab={tab} role={role} canManageFees={isPrimaryAdmin} onSelect={selectEvent} onEdit={()=>editEvent(selectedEvent)}/>}
        {tab==='local_sale'&&canManageEvents&&selectedEvent&&<LocalSaleForm key={selectedEvent.id} event={selectedEvent}/>}
        {isLocalDemo && <p className="demo-warning">Demonstração local — login, vendas e check-in neste navegador. Pagamentos simulados.</p>}
        {tab==='customers' && isPrimaryAdmin && !eventId
          ? <AdminCustomersByEvent events={availableEvents} orders={orders} />
          : ((canSeeOrders && ['customers','finance','reports','history'].includes(tab)) || (canManageEvents && tab==='coupons')) && <AdminOperations key={eventId + ':' + tab} tab={tab} eventId={eventId}/>}
        {tab === 'dashboard' && role !== 'checkin' && (
          <>
            <div className="admin-title">
              <div>
                <span className="section-kicker">{role === 'organizador' ? 'PAINEL DO ORGANIZADOR' : role === 'financeiro' ? 'PAINEL FINANCEIRO' : 'PAINEL ADMINISTRATIVO'}</span>
                <h1>{eventId ? 'Sobre o evento.' : 'Visão geral.'}</h1>
                {role === 'organizador' && <p className="admin-context-line"><Building2 size={14} />{currentUser.organizerName}</p>}
              </div>
              {canManageEvents && <button onClick={startNew} className="primary-small"><Plus />Novo evento</button>}
            </div>

            {(role==='organizador'||isPrimaryAdmin)&&!eventId&&<PromoterAccountCard key={currentUser.id} userId={currentUser.id}/>}
            <div className="admin-stats">
              <div><span>Eventos ativos</span><strong>{activeEvents.length}</strong></div>
              <div><span>Pedidos</span><strong>{visibleOrders.length}</strong></div>
              <div><span>Ingressos vendidos</span><strong>{sold}</strong></div>
              <div><span>{isLocalDemo?'Faturamento demo':'Vendas confirmadas'}</span><strong>{brl(revenue)}</strong></div>
            </div>

            <section className="admin-panel">
              <h2>{eventId ? 'Informações do evento' : 'Eventos recentes'}</h2>
              {visibleEvents.slice(0, 5).map((event) => {
                const status = eventStatus(event)
                return (
                  <div className="admin-row" key={event.id}>
                    <img src={event.image} alt="" />
                    <div><strong>{event.title}</strong><span>{event.date} • {event.location}</span></div>
                    <span className={status.className}>{status.label}</span>
                    {canManageEvents && selectedEvent?.id === event.id
                      ? <button className="ghost-btn admin-event-management-link" onClick={() => editEvent(event)}>Editar evento</button>
                      : selectedEvent?.id !== event.id && <Link className="admin-event-management-link" onClick={showEventManagement} to={'/admin/evento/'+encodeURIComponent(event.id)+'/dashboard'}>Gerenciar evento</Link>}
                  </div>
                )
              })}
              {visibleEvents.length === 0 && <p className="muted">Nenhum evento disponível para este acesso.</p>}
            </section>
            {selectedEvent && <section className="admin-panel" aria-label="Dados deste evento">
              <h2>Sobre {selectedEvent.title}</h2>
              <p>{selectedEvent.description}</p>
              <p>{selectedEvent.date} • {selectedEvent.time} • {selectedEvent.location}</p>
              <p>{selectedEvent.address} • {selectedEvent.city}</p>
              {(canManageEvents||canCheckin)&&<VipPanel key={selectedEvent.id} event={selectedEvent}/>}<h3>Atrações deste evento</h3>
              {normalizeAttractions(selectedEvent.attractions).length ? <ul>{normalizeAttractions(selectedEvent.attractions).map(item => <li key={item.id}>{item.name} • {item.startTime || 'Horário a definir'}{!item.visible && ' • Oculta no site'}</li>)}</ul> : <p className="muted">Nenhuma atração cadastrada. Use Editar este evento para adicionar.</p>}
              <h3>Ingressos e lotes deste evento</h3>
              {(selectedEvent.ticketTypes || []).map(ticket=><div className="order-row" key={ticket.id}><div><strong>{ticket.name} • {ticket.batch}</strong><span>{ticket.sector || ticket.name} • {ticket.active===false?'Inativo':'Ativo'}</span></div><div><strong>{brl(ticket.price)}</strong><span>{getRemaining(selectedEvent,ticket)} disponível(is) de {ticket.available}</span></div></div>)}
              <Link className="ghost-btn" to={getEventPublicPath(selectedEvent)+'?preview=1'} target="_blank">Ver página do evento</Link>
            </section>}
          </>
        )}

        {tab === 'events' && canManageEvents && !editing && (
          <>
            <div className="admin-title">
              <div><span className="section-kicker">GERENCIAMENTO</span><h1>Eventos.</h1></div>
              <div className="admin-actions">
                <button onClick={startNew} className="primary-small"><Plus />Novo evento</button>
              </div>
            </div>

            <div className="admin-event-list">
              {visibleEvents.map((event) => {
                const status = eventStatus(event)
                const publicPath = getEventPublicPath(event)
                return (
                  <article key={event.id} className={event.archived ? 'admin-event-archived' : ''}>
                    <img src={event.image} alt="" />
                    <div className="admin-event-copy">
                      <span>{event.category}</span>
                      <h3>{event.title}</h3>
                      <p>{event.date} • {event.location}</p>
                      <small className="admin-organizer-name">{event.organizerName || 'Organização principal'}</small>
                      <small className="admin-public-path">{publicPath}</small>
                      <span className={status.className}>{status.label}</span>
                    </div>
                    <div className="event-admin-actions event-admin-actions-rich">
                      <Link className="admin-event-management-link" onClick={showEventManagement} to={'/admin/evento/'+encodeURIComponent(event.id)+'/dashboard'}>Gerenciar evento</Link>
                      <a className="admin-action-button" href={`${window.location.origin}${publicPath}?preview=1`} target="_blank" rel="noreferrer"><Eye size={16} />Visualizar</a>
                      <button className="admin-action-button" onClick={() => copyPublicLink(event)}><Copy size={16} />{copiedId === event.id ? 'Copiado!' : 'Copiar link'}</button>
                      <button className="admin-action-button" onClick={() => editEvent(event)}><Pencil size={16} />Editar</button>
                      <button className="admin-action-button" onClick={() => duplicateEvent(event)}><Files size={16} />Duplicar</button>
                      {!event.archived && <button className="admin-action-button" onClick={() => togglePublished(event)}>{event.published ? <EyeOff size={16} /> : <Eye size={16} />}{event.published ? 'Ocultar' : 'Mostrar'}</button>}
                      {!event.archived ? (
                        <button className="admin-action-button archive-action" onClick={() => archiveEvent(event)}><Archive size={16} />Arquivar</button>
                      ) : (
                        <button className="admin-action-button" onClick={() => restoreEvent(event)}><RefreshCw size={16} />Restaurar</button>
                      )}
                      <button className="admin-action-button danger" onClick={() => removeEventPermanently(event)}><Trash2 size={16} />Excluir evento</button>
                    </div>
                  </article>
                )
              })}
            </div>
          </>
        )}

        {tab === 'events' && canManageEvents && editing && (
          <>
            <div className="admin-title">
              <div><span className="section-kicker">EDITOR DE EVENTO</span><h1>{editing.title || 'Novo evento'}</h1></div>
              <div className="admin-actions"><button className="ghost-btn" disabled={uploadingImage} onClick={() => setEditing(null)}>Cancelar</button><button className="primary-small" disabled={uploadingImage} onClick={save}><Save />{uploadingImage ? 'Enviando imagem...' : 'Salvar'}</button></div>
            </div>

            <div key={editing.id} className="event-editor" onInputCapture={e=>clearEditorFieldError(e.target)} onChangeCapture={e=>clearEditorFieldError(e.target)}>
              {saveError&&<p className="event-save-error" role="alert" tabIndex={-1}>{saveError}</p>}
              <EditorSection title="Informações principais">
                <div className="form-grid">
                  <label>Nome<input id="event-title" value={editing.title} onChange={(e) => setEditing({ ...editing, title: e.target.value })} /></label>
                  <label>Categoria<input value={editing.category} onChange={(e) => setEditing({ ...editing, category: e.target.value })} /></label>
                  {role === 'admin' && (
                    <EventOrganizerField value={editing.organizerId} options={organizerOptions} onChange={organization => setEditing(event => ({ ...event, organizerId: organization.id, organizerName: organization.name }))} />
                  )}
                  <label className="full">Slug / link público<input value={editing.slug || ''} onChange={(e) => setEditing({ ...editing, slug: slugifyEventTitle(e.target.value) })} placeholder={slugifyEventTitle(editing.title) || 'nome-do-evento'} /></label>
                  <label>Data curta<input value={editing.shortDate} onChange={(e) => setEditing({ ...editing, shortDate: e.target.value })} /></label>
                  <label>Data completa<input id="event-date" value={editing.date} onChange={(e) => setEditing({ ...editing, date: e.target.value })} /></label>
                  <label>Horário<input id="event-time" value={editing.time} onChange={(e) => setEditing({ ...editing, time: e.target.value })} /></label>
                  <label>Local<input id="event-location" value={editing.location} onChange={(e) => setEditing({ ...editing, location: e.target.value })} /></label>
                  <label className="full">Link do Google Maps (opcional)<input id="event-maps" type="url" value={editing.mapsUrl || ''} onChange={(e) => setEditing({ ...editing, mapsUrl: e.target.value })} placeholder="Cole aqui o link compartilhado do Google Maps"/><small>Este link será aberto pelo botão “Ver localização” no evento público.</small></label>
                  <label>Endereço<input id="event-address" value={editing.address} onChange={(e) => setEditing({ ...editing, address: e.target.value })} /></label>
                  <label>Cidade/UF<input id="event-city" value={editing.city} onChange={(e) => setEditing({ ...editing, city: e.target.value })} /></label>
                  <label>Badge<input value={editing.badge} onChange={(e) => setEditing({ ...editing, badge: e.target.value })} /></label>
                  <label>Status de venda<input value={editing.salesStatus} onChange={(e) => setEditing({ ...editing, salesStatus: e.target.value })} /></label>
                  <EventImageField value={editing.image} organizationId={role === 'organizador' ? currentUser.organizerId : editing.organizerId} onChange={image => setEditing(event => event ? { ...event, image } : event)} onBusyChange={setUploadingImage} />
                  <label className="full">Descrição<textarea value={editing.description} onChange={(e) => setEditing({ ...editing, description: e.target.value })} /></label>
                  <label className="check-label"><input type="checkbox" checked={Boolean(editing.published)} onChange={(e) => setEditing({ ...editing, published: e.target.checked, archived: false })} /> Publicado no site</label>
                </div>
              </EditorSection>

              <VenueMapEditor event={editing} organizationId={role === 'organizador' ? currentUser.organizerId : editing.organizerId} onChange={setEditing} onBusyChange={setUploadingVenueMap}/>
              <ExperienceEditor event={editing} onChange={setEditing} isPrimaryAdmin={isPrimaryAdmin}/>
              <AttractionEditor key={editing.id} value={editing.attractions} organizationId={role === 'organizador' ? currentUser.organizerId : editing.organizerId} onChange={attractions => setEditing(event => ({ ...event, attractions }))} onBusyChange={setUploadingAttractions}/>

              <EditorSection title="Ingressos e preços">
                <div className="editor-section-head"><span>Tipos, lotes e unidades</span><button type="button" className="ghost-btn" onClick={addTicket}><Plus />Adicionar tipo de ingresso</button></div>
                <p className="ticket-editor-explanation">Clique na faixa de um ingresso ou lote para abrir a edição. Para criar áreas reservadas com vários números, abra “Mapa do evento, camarotes e mesas” acima.</p>
                <TicketEditorTools tickets={editing.ticketTypes} query={ticketSearch} onQuery={setTicketSearch}/>
                {editing.ticketTypes.map((ticket, index) => (
                  <TicketBatchEditor
                    key={ticket.id}
                    ticket={ticket}
                    index={index}
                    isLocalDemo={isLocalDemo}
                    autoReveal={ticket.id===newTicketId}
                    hidden={!searchText([ticket.name,ticket.sector,ticket.batch].join(' ')).includes(searchText(ticketSearch))}
                    hasOrders={orders.some(order=>order.ticketId===ticket.id)}
                    onConfigureTables={options=>configureTables(ticket.id,options)}
                    onChange={(field,value)=>updateTicket(index,field,value)}
                    onRemove={()=>removeTicket(index)}
                    onSetSoldInPerson={markableUnitIds.has(ticket.id)&&isExclusiveSaleUnit(ticket)?sold=>updateInPersonSale(editing.id,ticket.id,sold):undefined}
                  />
                ))}
                <div className="ticket-section-save"><button type="button" className="primary-small" disabled={uploadingImage} onClick={save}><Save size={17}/>{uploadingImage ? 'Aguarde...' : 'Salvar ingressos e preços'}</button><small>Salva o evento com os ingressos, lotes e preços atuais.</small></div>
              </EditorSection>
            </div>
          </>
        )}

        {tab === 'fees' && selectedEvent && (isPrimaryAdmin || (role === 'organizador' && selectedEvent.feeEditableByOrganizer)) && (
          <EventFeeSettings event={selectedEvent} role={role} isPrimaryAdmin={isPrimaryAdmin} saveEvent={saveEvent} />
        )}

        {tab === 'orders' && canSeeOrders && (
          <>
            <div className="admin-title"><div><span className="section-kicker">VENDAS</span><h1>{selectedEvent ? 'Pedidos deste evento.' : 'Pedidos.'}</h1></div></div>
            <SalesCleanup event={selectedEvent} orders={visibleOrders}/><section className="admin-panel">
              <div className="form-grid"><label>Buscar cliente ou pedido<input value={orderSearch} onChange={e=>setOrderSearch(e.target.value)} placeholder="Nome, CPF, e-mail, telefone ou número do pedido"/></label><label>Status do pedido<select value={orderStatus} onChange={e=>setOrderStatus(e.target.value)}><option value="">Todos</option><option value="pending">Pendente</option><option value="paid">Pago confirmado</option><option value="approved">Aprovado</option><option value="cancelled_refunded">Cancelado ou estornado</option><option value="cancelled">Cancelado</option><option value="refunded">Estornado</option></select></label></div>
              {(orderStatus||reportDetail||orderSearch)&&<div className="report-filter-notice" role="status"><span>{orderStatus==='paid'?'Exibindo somente pedidos pagos confirmados.':orderStatus==='cancelled_refunded'?'Exibindo pedidos cancelados e estornados.':'Filtros aplicados aos pedidos.'}{reportDetail?' Destaque por pedido: '+orderDetailLabels[reportDetail]+'.':''}</span><button type="button" className="ghost-btn" onClick={clearOrderFilters}>Limpar filtros</button></div>}
              <EventOrderList key={eventId + ':' + orderStatus + ':' + orderSearch} eventId={eventId} events={visibleEvents} filterStatus={orderStatus} reportDetail={reportDetail} autoExpand={Boolean(orderStatus)} orders={visibleOrders.filter(o=>matchesOrderStatus(o,orderStatus)&&matchesBuyerSearch(o,orderSearch))} cancelOrder={cancelOrder} canViewCpf={['admin','organizador'].includes(role)}/>
            </section>
          </>
        )}

        {tab === 'checkin' && canCheckin && (
          <>
            <div className="admin-title"><div><span className="section-kicker">PORTARIA</span><h1>Check-in do evento.</h1></div></div>
            <section className="checkin-panel">
              {!isLocalDemo && <><div>{scopedSummary.map(s=><p key={s.event_id}>{events.find(e=>e.id===s.event_id)?.title}: {s.checked_in} / {s.issued} entradas</p>)}</div><details><summary>Histórico recente</summary>{scopedCheckins.map(c=><p key={c.id}>{new Date(c.created_at).toLocaleString('pt-BR')} • operador {c.operator_id}</p>)}</details></>}
              <ScanLine /><h2>Digite ou escaneie o código</h2>
              <p className="muted">Este acesso valida apenas ingressos dos eventos permitidos para este perfil.</p>
              {selectedEvent ? <CameraScanner onScan={code=>{setScan(code); doScan(code)}}/> : <p>Selecione um evento no filtro acima para abrir a portaria.</p>}<div className="checkin-form"><input value={scan} onChange={(e) => setScan(e.target.value)} placeholder="ING-..." /><button className="primary-small" disabled={!selectedEvent || scanBusy} onClick={() => doScan()}>{scanBusy ? 'Validando...' : 'Validar'}</button></div>
              {scanResult && <>
                <div className={`scan-result ${scanResult}`} role="status" aria-live="assertive" aria-atomic="true">
                  {scanResult === 'error' ? <><ShieldCheck /><span>VALIDAÇÃO NÃO CONFIRMADA<small>{scanFeedback.message}</small></span></> : scanResult === 'wrong_event' ? <><XCircle /><span>INGRESSO DE OUTRO EVENTO<small>Entrada não registrada.</small></span></> : scanResult === 'valid' ? <><CheckCircle2 /><span>INGRESSO VÁLIDO<small>Entrada autorizada e registrada.</small></span></> : scanResult === 'used' ? <><XCircle /><span>INGRESSO JÁ USADO<small>JÁ UTILIZADO — não autorize outra entrada.</small></span></> : scanResult === 'cancelled' ? <><XCircle /><span>ENTRADA NÃO AUTORIZADA<small>Ingresso cancelado ou pagamento não confirmado.</small></span></> : scanResult === 'forbidden' ? <><ShieldCheck /><span>SEM PERMISSÃO<small>Seu perfil não pode validar neste evento.</small></span></> : <><XCircle /><span>INGRESSO INVÁLIDO<small>Código não encontrado. Entrada não autorizada.</small></span></>}
                </div>
                {scanFeedback?.holderName && ['valid','used','cancelled'].includes(scanResult) && <div className="checkin-ticket-details">
                  <strong>{scanFeedback.holderName}</strong>
                  {scanFeedback.holderCpf && <span>CPF {formatCpf(scanFeedback.holderCpf)}</span>}
                  <span>{[scanFeedback.ticketName,scanFeedback.batch].filter(Boolean).join(' • ')}</span>
                  {scanFeedback.orderId && <small>Pedido {scanFeedback.orderId}</small>}
                </div>}
              </>}
            </section>
          </>
        )}

        {tab === 'event_promoters' && selectedEvent && canManageEvents && <EventSalesPromoters key={selectedEvent.id} event={selectedEvent} isPrimaryAdmin={isPrimaryAdmin}/>}
        {tab === 'event_team' && selectedEvent && canManageEvents && <EventCheckinTeam key={selectedEvent.id} event={selectedEvent}/> }
        {tab === 'team' && canManageTeam && (
          <>
            <AdminAccounts />
            {!isLocalDemo && <details className="admin-panel admin-advanced-tools"><summary>Organizações e ferramentas avançadas</summary><OrganizationManager/><LocalDataImport/></details>}
          </>
        )}
      </main>
    </div>
  )
}


