import { useId } from 'react'
import { Sparkles, TrendingUp, Users } from 'lucide-react'
import { eventSalesMoney } from '../services/eventSalesPromoters'
import './EventSalesNetworkProgress.css'

const count = new Intl.NumberFormat('pt-BR')
const monthName = new Intl.DateTimeFormat('pt-BR', { month: 'long', year: 'numeric', timeZone: 'UTC' })
const asCount = value => Math.max(0, Number(value) || 0)
const percent = bps => `${count.format(bps / 100)}%`
const levels = [
  { key: 'first', label: '1º nível · Indicações diretas' },
  { key: 'second', label: '2º nível · Indicações do segundo nível' },
]

function periodLabel(month) {
  return /^\d{4}-(?:0[1-9]|1[0-2])$/.test(month || '')
    ? monthName.format(new Date(`${month}-01T00:00:00Z`))
    : ''
}

function NetworkMemberProgress({ member, tiers, maxRate }) {
  const units = asCount(member.tickets)
  const nextUnits = asCount(member.next_units)
  const remaining = nextUnits - units
  const nextTier = tiers.find(tier => Number(tier.units) === nextUnits)
  const rate = asCount(member.rate_bps)
  const memberAccepted = member.monthly_accepted !== false
  const reachedMax = memberAccepted && remaining <= 0 && maxRate > 0 && rate >= maxRate

  return <li className="event-sales-network-progress-member">
    <div className="event-sales-network-progress-member-header">
      <strong>{member.name}</strong>{memberAccepted && <span>{percent(rate)} de bônus</span>}
    </div>
    {memberAccepted ? <div className="event-sales-network-progress-numbers">
      <span>{count.format(units)} {units === 1 ? 'unidade confirmada' : 'unidades confirmadas'}</span>
      <span>Bônus apurado <strong>{eventSalesMoney(member.bonus_cents)}</strong></span>
    </div> : <small>Aguardando aceite das condições mensais.</small>}
    {memberAccepted && maxRate > 0 && <div className="event-sales-network-progress-meter">
      <progress max={maxRate} value={rate} aria-label={`Bônus de ${member.name}`} aria-valuetext={`${percent(rate)} de ${percent(maxRate)}`}/>
      {remaining > 0 && <small>{remaining === 1 ? 'Falta 1 unidade' : `Faltam ${count.format(remaining)} unidades`} para {nextTier ? `chegar a ${percent(nextTier.rateBps)}` : 'a próxima faixa'}.</small>}
    </div>}
    {reachedMax && <small className="event-sales-network-progress-reached">Faixa máxima de {percent(maxRate)} atingida.</small>}
    {memberAccepted && !units && remaining <= 0 && !reachedMax && maxRate > 0 && <small>Aguardando a primeira venda confirmada.</small>}
  </li>
}

export default function EventSalesNetworkProgress({ row }) {
  const id = useId()
  const monthly = row.monthly_commissions
  const terms = row.monthly_terms === undefined ? row.monthly_agreement?.terms : row.monthly_terms
  const accepted = row.monthly_network_accepted ?? row.monthly_agreement?.accepted
  const period = periodLabel(monthly?.month || row.commission_month)
  const eligible = Boolean(monthly && terms && accepted)
  const members = Array.isArray(row.network_members) ? row.network_members : []
  const plans = levels.map((level, index) => {
    const tiers = Array.isArray(terms?.[level.key]) ? terms[level.key] : []
    return {
      ...level,
      tiers,
      maxRate: tiers.reduce((max, tier) => Math.max(max, asCount(tier.rateBps)), 0),
      members: members.filter(member => Number(member.level) === index + 1),
    }
  })
  const maxRate = Math.max(...plans.map(plan => plan.maxRate))
  const heading = eligible && maxRate > 0
    ? `Ganhe até ${percent(maxRate)} sobre as vendas da sua equipe!`
    : 'Bônus nas vendas da sua equipe'

  return <section className="event-sales-network-progress" aria-labelledby={id}>
    <header className="event-sales-network-progress-heading">
      <Sparkles size={23} aria-hidden="true"/>
      <div><h4 id={id}>{heading}</h4>{period && <small>{period}</small>}</div>
    </header>
    {(!monthly || !terms) && <p>As faixas de bônus ficam disponíveis nos meses em que o plano mensal do evento está ativo.</p>}
    {monthly && terms && !accepted && <p>As faixas de bônus da equipe aparecem após o aceite das condições mensais do evento.</p>}
    {eligible && <>
      <p>Cada licenciado tem a própria meta de unidades confirmadas no mês. A faixa atingida vale para as vendas elegíveis do licenciado, após descontos e sem taxa da plataforma.</p>
      {!members.length && <p className="event-sales-network-progress-empty"><Users size={18} aria-hidden="true"/>Nenhum licenciado nesta equipe.</p>}
      <div className="event-sales-network-progress-levels">
        {plans.map(plan => {
          const firstBonus = plan.tiers.find(tier => tier.rateBps > 0)
          const maxTier = plan.tiers.find(tier => Number(tier.rateBps) === plan.maxRate)
          return <section className="event-sales-network-progress-level" aria-labelledby={`${id}-${plan.key}`} key={plan.key}>
            <div className="event-sales-network-progress-level-header">
              <h5 id={`${id}-${plan.key}`}>{plan.label}</h5>
              <span><TrendingUp size={15} aria-hidden="true"/>{plan.maxRate > 0 ? `Até ${percent(plan.maxRate)}` : '0% de bônus'}</span>
            </div>
            {firstBonus && <p className="event-sales-network-progress-thresholds">
              {firstBonus.units > 0 ? `Primeira faixa com ${count.format(firstBonus.units)} unidades.` : 'Bônus desde a primeira unidade.'}
              {maxTier && maxTier.units > firstBonus.units && ` Faixa máxima com ${count.format(maxTier.units)} unidades.`}
            </p>}
            {plan.members.length
              ? <ul>{plan.members.map(member => <NetworkMemberProgress key={member.id} member={member} tiers={plan.tiers} maxRate={plan.maxRate}/>)}</ul>
              : members.length > 0 && <p className="event-sales-network-progress-thresholds">Nenhum licenciado neste nível.</p>}
          </section>
        })}
      </div>
    </>}
  </section>
}
