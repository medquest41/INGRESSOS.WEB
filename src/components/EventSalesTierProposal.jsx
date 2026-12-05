import { useState } from 'react'
import { eventSales } from '../services/eventSalesPromoters'
import { EventSalesTierTerms } from './EventSalesPromoters'

export default function EventSalesTierProposal({ row, onRefresh }) {
  const proposal = row.pending_tier_change
  const [accepted, setAccepted] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  async function accept(event) {
    event.preventDefault()
    if (!accepted || busy) return
    setBusy(true)
    setError('')
    try {
      await eventSales('accept_tiers', {
        id: row.id,
        revisionId: proposal.id,
        tiers: proposal.tiers,
        accepted: true,
      })
      onRefresh()
    } catch (err) {
      setAccepted(false)
      setError(err.message || 'Não foi possível aceitar as faixas.')
    } finally {
      setBusy(false)
    }
  }

  return <form className="event-sales-tier-editor" aria-label="Proposta de faixas de comissão" onSubmit={accept}>
    <h4>{row.monthly_agreement?'Proposta de faixas fora do programa mensal':'Proposta de faixas de comissão'}</h4>
    <p>Até você aceitar, valem as condições atuais. As novas faixas se aplicam aos próximos pagamentos confirmados. As vendas confirmadas anteriores contam para as metas e mantêm a comissão apurada.</p>
    <p>Comissão inicial de <strong>{(row.commission_value / 100).toLocaleString('pt-BR')}%</strong> sobre os ingressos, após descontos e sem a taxa da plataforma.</p>
    {proposal.tiers.length
      ? <EventSalesTierTerms tiers={proposal.tiers}/>
      : <p>A proposta remove todas as faixas. A comissão inicial passa a valer para todas as novas confirmações.</p>}
    <label className="check16">
      <input type="checkbox" checked={accepted} disabled={busy} onChange={event => setAccepted(event.target.checked)}/>
      Li e aceito estas condições de comissão.
    </label>
    {error && <p role="alert" className="auth-error">{error}</p>}
    <button className="primary-small" type="submit" disabled={!accepted || busy}>
      {busy ? 'Aceitando…' : 'Aceitar mudança de comissão'}
    </button>
    {error && <button className="ghost-btn" type="button" onClick={onRefresh}>Atualizar proposta</button>}
  </form>
}
