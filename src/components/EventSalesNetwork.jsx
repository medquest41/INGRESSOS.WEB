import { useState } from 'react'
import { eventSalesNetworkLink } from '../services/eventSalesPromoters'
import { SalesLink } from './EventSalesPromoters'

export default function EventSalesNetwork({ row }) {
  const [showLink, setShowLink] = useState(false)
  const inviteUrl = row.active && row.event_published !== false && !row.event_archived
    ? eventSalesNetworkLink(row.network_token)
    : ''
  if (!inviteUrl) return null

  return <section className="event-sales-person" aria-label="Indicar novos promotores">
    <h4>Indique novos promotores</h4>
    <p>Envie este link a quem quer divulgar o evento. O organizador analisa a solicitação antes de liberar o convite.</p>
    {row.monthly_terms
      ? <p>O bônus de cada indicação segue as faixas mensais das vendas confirmadas de cada promotor, em até dois níveis.</p>
      : <p>Você ganha 0,5% nas vendas confirmadas de quem você indicar e de quem essas pessoas indicarem. O bônus dos dois níveis considera o valor dos ingressos após descontos, sem a taxa da plataforma, e aparece separado da sua comissão pelas próprias vendas.</p>}
    {showLink
      ? <SalesLink url={inviteUrl} label="Link para indicar promotores" copyLabel="Copiar link de indicação" whatsappText={`Quer divulgar ${row.event_title}? Veja a indicação e solicite sua participação pelo link.`}/>
      : <button className="ghost-btn" type="button" onClick={() => setShowLink(true)}>Gerar link de indicação</button>}
  </section>
}
