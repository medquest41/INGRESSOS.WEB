import { useState } from 'react'
import { eventSalesNetworkLink } from '../services/eventSalesPromoters'
import PromoterLinkHelp from './PromoterLinkHelp'
import { SalesLink } from './EventSalesPromoters'

const label = 'Link para novos licenciados'
const percent = basisPoints => `${(basisPoints / 100).toLocaleString('pt-BR')}%`

function MonthlyReferralHelp({ terms }) {
  const own = terms?.own?.at(-1)?.rateBps ?? 2500
  const first = terms?.first?.at(-1)?.rateBps ?? 500
  const second = terms?.second?.at(-1)?.rateBps ?? 500
  return <p>Com o plano mensal aceito, as comissões podem somar até <strong>{percent(own + first + second)} por venda</strong>. Quem vende recebe até {percent(own)} nas próprias vendas. Quem indicou pode receber até {percent(first)} no primeiro nível e até {percent(second)} no segundo. A faixa atingida vale para as vendas elegíveis de cada indicado no mês.</p>
}

export default function EventSalesNetwork({ row, licenseListId }) {
  const [showLink, setShowLink] = useState(false)
  const inviteUrl = row?.active && row.event_published !== false && !row.event_archived
    ? eventSalesNetworkLink(row.network_token)
    : ''
  const terms = row?.monthly_agreement?.terms || row?.monthly_terms

  return <section className="event-sales-person" aria-label={label}>
    <PromoterLinkHelp label={label}>
      <p>Use este link para indicar quem quer vender ingressos {row ? <>de <strong>{row.event_title}</strong></> : 'do seu evento'}. O indicado cria uma conta ou entra, solicita participar e aceita as condições do convite que o organizador liberar.</p>
      <MonthlyReferralHelp terms={terms}/>
      <p>O programa considera os ingressos com pagamento confirmado, após descontos e sem a taxa da plataforma. O indicado aparece na sua equipe depois de aceitar.</p>
      {row&&!terms&&<p>O bônus atual deste evento é de 0,5% em cada um dos dois níveis. As faixas mensais começam após o Admin ativar o plano e os promotores aceitarem.</p>}
    </PromoterLinkHelp>
    <p>Convide alguém para fazer parte da sua equipe de promotores{row?` em ${row.event_title}`:''}.</p>
    {!inviteUrl && <p>{row ? 'O link fica disponível enquanto sua divulgação está ativa e o evento está publicado.' : 'Aceite o convite para divulgar um evento e liberar este link.'}</p>}
    <div className="event-sales-link-actions">
      {inviteUrl && !showLink && <button className="ghost-btn" type="button" onClick={() => setShowLink(true)}>Gerar link de indicação</button>}
      {licenseListId && <a className="primary-small" href={`#${licenseListId}`}>Ver meus licenciados</a>}
    </div>
    {inviteUrl && showLink && <SalesLink url={inviteUrl} label={label} hideLabel copyLabel="Copiar link de indicação" whatsappText={`Quer divulgar ${row.event_title}? Veja a indicação e solicite sua participação pelo link.`}/>}
  </section>
}
