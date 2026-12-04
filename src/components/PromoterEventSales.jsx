import { useEffect, useState } from 'react'
import { commissionLabel, eventSales, eventSalesLink } from '../services/eventSalesPromoters'
import { SalesFigures, SalesLink } from './EventSalesPromoters'
import EventSalesNetwork from './EventSalesNetwork'
import EventSalesTierProposal from './EventSalesTierProposal'

export default function PromoterEventSales({ requestedEvent, showEmpty }) {
  const [snapshot, setSnapshot] = useState({ rows: null, failed: false })
  const [selectedId, setSelectedId] = useState('')
  const [refresh, setRefresh] = useState(0)

  useEffect(() => {
    let active = true
    let loading = false

    async function load() {
      if (loading) return
      loading = true
      try {
        const rows = await eventSales('mine')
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
  }, [refresh])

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

  return <section className="promoter-link event-sales" aria-label="Vendas de ingressos por evento">
    <h3>Vendas de ingressos por evento</h3>
    {failed && <p role="alert">Não foi possível atualizar as vendas. <button type="button" className="ghost-btn" onClick={() => setRefresh(value => value + 1)}>Tentar novamente</button></p>}
    {rows === null && !failed && <p role="status">Carregando seus eventos…</p>}
    {rows?.length === 0 && <p>Assim que você aceitar o convite de um organizador para divulgar um evento, seu link aparecerá aqui.</p>}
    {selected && <>
      <label>Selecione o evento<select value={selected.event_id} onChange={event => setSelectedId(event.target.value)}>
        {events.map(event => <option key={event.event_id} value={event.event_id}>{event.event_title}</option>)}
      </select></label>
      {selected.salesUrl
        ? <SalesLink key={selected.event_id} url={selected.salesUrl} label="Link de venda de ingressos" copyLabel="Copiar link de vendas"/>
        : <p>Link indisponível para novas vendas neste evento. Você pode consultar as comissões já apuradas.</p>}
      <p>{commissionLabel(selected)}. Sua comissão entra na apuração quando o pagamento do pedido é confirmado.</p>
      <SalesFigures row={selected}/>
      {selected.pending_tier_change&&<EventSalesTierProposal key={selected.pending_tier_change.id} row={selected} onRefresh={() => setRefresh(value => value + 1)}/>}
      <EventSalesNetwork key={selected.event_id} row={selected}/>
      <button className="ghost-btn" type="button" onClick={() => setRefresh(value => value + 1)}>Atualizar vendas</button>
    </>}
  </section>
}
