import { useEffect, useState } from 'react'
import { commissionLabel, eventSales, eventSalesLink } from '../services/eventSalesPromoters'
import { SalesFigures, SalesLink } from './EventSalesPromoters'
import EventSalesNetwork from './EventSalesNetwork'
import EventSalesTierProposal from './EventSalesTierProposal'
import EventSalesTeam from './EventSalesTeam'

const brasiliaMonth = new Intl.DateTimeFormat('sv-SE', { timeZone: 'America/Sao_Paulo', year: 'numeric', month: '2-digit' })

export default function PromoterEventSales({ requestedEvent, showEmpty }) {
  const [snapshot, setSnapshot] = useState({ rows: null, failed: false })
  const [selectedId, setSelectedId] = useState('')
  const [refresh, setRefresh] = useState(0)
  const [month, setMonth] = useState('')
  const [currentMonth] = useState(() => brasiliaMonth.format(new Date()))

  useEffect(() => {
    let active = true
    let loading = false

    async function load() {
      if (loading) return
      loading = true
      try {
        const rows = await eventSales('mine', month ? { month } : {})
        if (active) setSnapshot({ rows: rows || [], failed: false })
      } catch {
        if (active) setSnapshot(previous => ({ ...previous, failed: true }))
      } finally {
        loading = false
      }
    }

    function refreshVisible() {
      if (!document.hidden) void load()
    }

    void load()
    const timer = window.setInterval(refreshVisible, 60_000)
    document.addEventListener('visibilitychange', refreshVisible)
    return () => {
      active = false
      window.clearInterval(timer)
      document.removeEventListener('visibilitychange', refreshVisible)
    }
  }, [month, refresh])

  const { rows, failed } = snapshot
  if (!showEmpty && !requestedEvent && !rows?.length) return null

  const events = (rows || []).map(row => ({
    ...row,
    salesUrl: row.active && row.event_published !== false && !row.event_archived
      ? eventSalesLink(row.event_slug || row.event_id, row.referral_secret)
      : '',
  }))
  const requested = events.find(row => row.event_id === requestedEvent || row.event_slug === requestedEvent)
  const selected = events.find(row => row.event_id === selectedId) || requested || events.find(row => row.salesUrl) || events[0]
  const showTeam = Array.isArray(selected?.network_members) || selected?.monthly_commissions || selected?.monthly_agreement
  const licenseListId = showTeam ? `meus-licenciados-${selected.id}` : undefined
  const selectedMonth = selected?.monthly_commissions?.month || selected?.commission_month
  const refreshSales = () => setRefresh(value => value + 1)

  return <section className="promoter-link event-sales" aria-label="Vendas de ingressos por evento">
    <h3>Vendas de ingressos por evento</h3>
    {failed && <p role="alert">Não foi possível atualizar as vendas. <button type="button" className="ghost-btn" onClick={() => setRefresh(value => value + 1)}>Tentar novamente</button></p>}
    {rows === null && !failed && <p role="status">Carregando seus eventos…</p>}
    {rows?.length === 0 && <EventSalesNetwork/>}
    {selected && <>
      <label>Selecione o evento<select value={selected.event_id} onChange={event => setSelectedId(event.target.value)}>
        {events.map(event => <option key={event.event_id} value={event.event_id}>{event.event_title}</option>)}
      </select></label>
      {selectedMonth && <label className="event-sales-period">Mês da apuração<input type="month" value={month || selectedMonth} max={currentMonth} onChange={event => {
        const value = event.target.value
        if (!value || (/^\d{4}-(?:0[1-9]|1[0-2])$/.test(value) && value <= currentMonth)) setMonth(value)
      }}/></label>}
      {selected.salesUrl
        ? <SalesLink key={`sales:${selected.event_id}`} url={selected.salesUrl} label="Link de venda de ingressos" copyLabel="Copiar link de vendas" whatsappText={`Bora para ${selected.event_title}? Veja os ingressos disponíveis pelo link.`}/>
        : <p>Link indisponível para novas vendas neste evento. Você pode consultar as comissões já apuradas.</p>}
      <EventSalesNetwork key={`network:${selected.event_id}`} row={selected} licenseListId={licenseListId}/>
      {!selected.monthly_commissions && <p>{commissionLabel(selected)}. Sua comissão entra na apuração quando o pagamento do pedido é confirmado.</p>}
      {showTeam && <EventSalesTeam key={`team:${selected.event_id}`} row={selected} onRefresh={refreshSales} licenseListId={licenseListId}/>}
      <SalesFigures row={selected} showOverview={!showTeam}/>
      {selected.pending_tier_change&&<EventSalesTierProposal key={selected.pending_tier_change.id} row={selected} onRefresh={refreshSales}/>}
      <button className="ghost-btn" type="button" onClick={refreshSales}>Atualizar vendas</button>
    </>}
  </section>
}
