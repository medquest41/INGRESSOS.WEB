import { useId, useMemo, useState } from 'react'
import { ChevronDown, Coins, Gift, Medal, Search, Sparkles, Ticket, Users, Workflow } from 'lucide-react'
import { eventSales, eventSalesMoney } from '../services/eventSalesPromoters'
import './EventSalesTeam.css'

const number = new Intl.NumberFormat('pt-BR')
const monthName = new Intl.DateTimeFormat('pt-BR', { month: 'long', year: 'numeric', timeZone: 'UTC' })
const asCount = value => Math.max(0, Number(value) || 0)
const formatPercent = bps => `${number.format(Number(bps) / 100)}%`
const formatBonus = bps => `+${number.format(Number(bps) / 100)} p.p.`
const normalizeName = value => String(value || '').normalize('NFD').replace(/\p{Diacritic}/gu, '').toLocaleLowerCase('pt-BR')

function formatMonth(month) {
  if (!/^\d{4}-(?:0[1-9]|1[0-2])$/.test(month || '')) return ''
  return monthName.format(new Date(`${month}-01T00:00:00Z`))
}

function partitionMembers(members) {
  const direct = []
  const childrenByParent = new Map()
  for (const member of members) {
    if (Number(member.level) === 1) direct.push(member)
    if (Number(member.level) === 2) {
      const children = childrenByParent.get(member.parent_id) || []
      children.push(member)
      childrenByParent.set(member.parent_id, children)
    }
  }
  const directIds = new Set(direct.map(member => member.id))
  const detached = [...childrenByParent].filter(([parentId]) => !directIds.has(parentId)).flatMap(([, children]) => children)
  return { direct, childrenByParent, detached }
}

function TeamMember({ member }) {
  const units = asCount(member.tickets)
  const remaining = asCount(member.next_units) - units
  const initial = [...(member.name || '').trim()][0]?.toLocaleUpperCase('pt-BR')
  return <article className="event-sales-team-member">
    <div className="event-sales-team-identity">
      <span className="event-sales-team-avatar" aria-hidden="true">{initial || <Users size={16}/>}</span>
      <div><strong>{member.name}</strong><small>{Number(member.level) === 1 ? '1º nível' : '2º nível'}</small></div>
    </div>
    <dl className="event-sales-team-member-figures">
      <div><dt>Unidades confirmadas</dt><dd>{number.format(units)}</dd></div>
      <div><dt>Bônus para você</dt><dd>{eventSalesMoney(member.bonus_cents)}{member.rate_bps != null && <small> · {formatPercent(member.rate_bps)}</small>}</dd></div>
    </dl>
    {remaining > 0 && <div className="event-sales-team-next">
      <small>Faltam {number.format(remaining)} {remaining === 1 ? 'unidade' : 'unidades'} para a próxima faixa.</small>
      <progress max={member.next_units} value={units} aria-label={`Próxima faixa de ${member.name} · ${number.format(units)} de ${number.format(member.next_units)} unidades`}/>
    </div>}
    {remaining <= 0 && Number(member.rate_bps) === 500 && <small className="event-sales-team-next event-sales-team-max">
      Comissão máxima desbloqueada! Continue ganhando 5% sobre as próximas vendas deste promotor.
    </small>}
  </article>
}

export function EventSalesMonthlyTerms({ terms, open, ownBonusBps = 0 }) {
  const ownTiers = terms.own?.map(tier=>({ ...tier, rateBps:Math.min(2500,tier.rateBps+ownBonusBps) }))
  const plans = [['Minhas vendas', ownTiers], ['Bônus do 1º nível', terms.first], ['Bônus do 2º nível', terms.second]]
  return <details className="event-sales-team-rules" open={open}>
    <summary><Sparkles size={19} aria-hidden="true"/>Como funciona</summary>
    <div className="event-sales-team-rules-content">
      <p><strong>Até 35% somando as comissões.</strong> Até 25% para quem vendeu, 5% para quem indicou e 5% para o segundo nível.</p>
      <p>A contagem recomeça a cada mês, no horário de Brasília. Ao atingir uma faixa, o percentual vale para as vendas confirmadas daquele mês que seguem estas condições. O cálculo considera o valor dos ingressos após descontos e sem a taxa da plataforma. Cada pessoa indicada tem a própria meta de bônus.</p>
      <div className="event-sales-team-rule-grid">
        {plans.filter(([, tiers]) => tiers?.length).map(([label, tiers]) => <section key={label}>
          <h5>{label}</h5>
          <ul>{tiers.map(tier => <li key={tier.units}>
            <strong>{formatPercent(tier.rateBps)}</strong> {tier.units <= 1 ? 'desde a primeira unidade' : `a partir de ${number.format(tier.units)} unidades`}
          </li>)}</ul>
        </section>)}
      </div>
      {terms.rewards?.length > 0 && <>
        <p>Os prêmios do mês consideram as unidades que você vendeu pelo seu link.</p>
        <ul>{terms.rewards.map(reward => <li key={reward.units}>{number.format(reward.units)} unidades · {reward.title}</li>)}</ul>
      </>}
    </div>
  </details>
}

export function EventSalesStartingRate({ rateBps, bonusBps, levelName }) {
  if (!(bonusBps > 0)) return null
  return <div className="event-sales-team-level-unlock">
    <Medal size={24} aria-hidden="true"/>
    <div>
      <strong>{levelName || 'Nível conquistado'} · {formatBonus(bonusBps)}</strong>
      <p>Você começa com {formatPercent(rateBps)} neste evento. O adicional vale em todas as suas faixas de venda própria deste evento, até 25%. A meta é recalculada para o próximo.</p>
    </div>
  </div>
}

function MonthlyAgreement({ memberId, agreement, onRefresh }) {
  const [accepted, setAccepted] = useState(false)
  const [busy, setBusy] = useState(false)
  const [submitted, setSubmitted] = useState(false)
  const [error, setError] = useState('')
  const effectiveMonth = formatMonth(String(agreement.effectiveFrom || '').slice(0, 7))
  const title = agreement.bonusAvailable ? 'Adicional disponível para este evento' : 'Proposta de comissão mensal'

  async function accept(event) {
    event.preventDefault()
    if (!accepted || busy || submitted) return
    setBusy(true)
    setError('')
    try {
      await eventSales('accept_monthly', {
        id: memberId,
        policyId: agreement.id,
        terms: agreement.terms,
        accepted: true,
        ...(agreement.startingRateBps != null ? { expectedStartingRateBps: agreement.startingRateBps } : {}),
        ...(agreement.bonusBps != null ? { expectedBonusBps: agreement.bonusBps } : {}),
      })
      setSubmitted(true)
      onRefresh?.()
    } catch (err) {
      setError(err.message || 'Não foi possível aceitar as condições.')
    } finally {
      setBusy(false)
    }
  }

  return <form className="event-sales-team-agreement" aria-label={title} onSubmit={accept}>
    <h5>{title}</h5>
    {effectiveMonth && <p>Vigência a partir de {effectiveMonth}.</p>}
    <EventSalesStartingRate rateBps={agreement.startingRateBps} bonusBps={agreement.bonusBps} levelName={agreement.levelName}/>
    <EventSalesMonthlyTerms terms={agreement.terms || {}} ownBonusBps={agreement.bonusBps || 0}/>
    {submitted
      ? <p role="status">Aceite registrado.</p>
      : <>
        <label className="check16"><input type="checkbox" checked={accepted} disabled={busy} onChange={event => setAccepted(event.target.checked)}/>Li e aceito estas condições de comissão mensal.</label>
        {error && <p className="auth-error" role="alert">{error}</p>}
        <button className="primary-small" type="submit" disabled={!accepted || busy}>{busy ? 'Aceitando…' : agreement.bonusAvailable ? 'Confirmar adicional' : 'Aceitar condições mensais'}</button>
      </>}
  </form>
}

const sparkAngles = [0, 45, 90, 135, 180, 225, 270, 315]

function RewardFireworks() {
  return <span className="event-sales-team-fireworks" aria-hidden="true">
    {sparkAngles.map(angle=><i key={angle} style={{'--spark-angle':angle+'deg'}}/>)}
  </span>
}

function MonthlyRewards({ rewards, units }) {
  const rewardHeading = useId()
  return <section className="event-sales-team-rewards" aria-labelledby={rewardHeading}>
    <h5 id={rewardHeading}><Gift size={20} aria-hidden="true"/>Prêmios por minhas vendas</h5>
    <ul>{rewards.map(reward => {
      const remaining = Math.max(0, reward.units - units)
      return <li key={reward.units} className={remaining ? '' : 'event-sales-team-reward-unlocked'}>
        <div><strong>{reward.title}</strong><span>{remaining ? `Faltam ${number.format(remaining)} unidades` : 'Meta atingida!'}</span></div>
        <progress max={reward.units} value={Math.min(units, reward.units)} aria-label={`${reward.title} · ${number.format(units)} de ${number.format(reward.units)} unidades`}/>
        {!remaining && <RewardFireworks/>}
      </li>
    })}</ul>
  </section>
}

function NextEventLevels({ levels, units }) {
  return <section className="event-sales-team-rewards">
    <h5><Medal size={20} aria-hidden="true"/>Níveis para o próximo evento</h5>
    <p>Você tem {number.format(units)} unidades confirmadas neste evento. A maior meta atingida define o adicional de vendas próprias no próximo evento do mesmo organizador.</p>
    <ul>{levels.map(level=>{
      const reached = units >= level.units
      return <li key={level.units} className={reached ? 'event-sales-team-reward-unlocked' : ''}>
        <div><strong>{level.levelName || `Meta de ${number.format(level.units)} unidades`}</strong><span>{formatBonus(level.bonusBps)} {reached ? '· Meta atingida' : `· Faltam ${number.format(level.units-units)}`}</span></div>
        <progress max={level.units} value={Math.min(units,level.units)} aria-label={`${level.levelName||'Nível'} · ${number.format(units)} de ${number.format(level.units)} unidades`}/>
      </li>
    })}</ul>
  </section>
}

export default function EventSalesTeam({ row, onRefresh, licenseListId }) {
  const headingId = useId()
  const [search, setSearch] = useState('')
  const members = useMemo(() => Array.isArray(row.network_members) ? row.network_members : [], [row.network_members])
  const { direct, childrenByParent, detached } = useMemo(() => partitionMembers(members), [members])
  const searchText = normalizeName(search.trim())
  const matches = member => !searchText || normalizeName(member.name).includes(searchText)
  const branches = direct.map(member => {
    const children = childrenByParent.get(member.id) || []
    if (matches(member)) return { member, children }
    const matchingChildren = children.filter(matches)
    return matchingChildren.length ? { member, children: matchingChildren } : null
  }).filter(Boolean)
  const matchingDetached = detached.filter(matches)
  const monthly = row.monthly_commissions
  const terms = row.monthly_terms
  const agreement = row.monthly_agreement
  const ownUnits = asCount(monthly ? monthly.tickets ?? row.tickets : row.tickets)
  const ownSalesCents = monthly ? monthly.sales_cents ?? row.monthly_own_sales_cents ?? 0 : row.sales_cents
  const period = formatMonth(monthly?.month || row.commission_month)
  const levels = [1, 2].map(level => {
    const figures = row.network_levels?.find(entry => Number(entry.level) === level)
    const people = members.filter(member => Number(member.level) === level)
    return {
      level,
      people: people.length,
      units: figures?.tickets ?? people.reduce((total, member) => total + asCount(member.tickets), 0),
      bonus: (level === 1 ? monthly?.first_cents : monthly?.second_cents) ?? figures?.bonus_cents ?? people.reduce((total, member) => total + Number(member.bonus_cents || 0), 0),
    }
  })
  const ownCents = monthly?.own_cents ?? row.commission_cents
  const startingRate = monthly?.starting_rate_bps || 0
  const bonusBps = monthly?.bonus_bps || 0
  const ownRate = Math.max(monthly?.own_rate_bps || 0, startingRate)
  const ownNext = terms?.own?.find(tier=>tier.units>ownUnits && Math.min(2500,tier.rateBps+bonusBps)>ownRate)
  const levelTotal = levels.reduce((total, level) => total + Number(level.bonus), 0)
  const teamCents = monthly ? levelTotal : (row.network_bonus_cents ?? levelTotal)

  return <section id={licenseListId} className="event-sales-team" aria-labelledby={headingId} tabIndex={-1}>
    <header className="event-sales-team-heading">
      <Users size={22} aria-hidden="true"/>
      <h4 id={headingId}>Meus licenciados</h4>
      {period && <span>{period}</span>}
    </header>
    {agreement && (!agreement.accepted || agreement.bonusAvailable) && <MonthlyAgreement key={`${agreement.id}/${Boolean(agreement.bonusAvailable)}`} memberId={row.id} agreement={agreement} onRefresh={onRefresh}/>}
    {bonusBps>0 && <EventSalesStartingRate rateBps={startingRate} bonusBps={bonusBps} levelName={monthly.level_name}/>}
    <dl className="event-sales-team-summary">
      <div className="event-sales-team-stat">
        <dt><Ticket size={17} aria-hidden="true"/>Minhas vendas</dt>
        <dd className="event-sales-team-stat-amount">{number.format(ownUnits)}<small> unidades confirmadas</small></dd>
        <dd className="event-sales-team-stat-line">Valor das vendas <strong>{eventSalesMoney(ownSalesCents)}</strong></dd>
        <dd className="event-sales-team-stat-line">Minha comissão <strong>{eventSalesMoney(ownCents)}</strong></dd>
        {monthly?.own_rate_bps != null && <dd className="event-sales-team-stat-line">Minha faixa <strong>{formatPercent(ownRate)}</strong></dd>}
        {startingRate>0 && <dd className="event-sales-team-stat-line">Comissão inicial conquistada <strong>{formatPercent(startingRate)}</strong></dd>}
        {monthly&&ownNext&&<dd className="event-sales-team-next">
          <small>Próxima faixa em {number.format(ownNext.units)} unidades</small>
          <progress max={ownNext.units} value={ownUnits} aria-label="Progresso para a próxima faixa das minhas vendas"/>
        </dd>}
      </div>
      {levels.map(level => <div className="event-sales-team-stat" key={level.level}>
        <dt><Workflow size={17} aria-hidden="true"/>{level.level === 1 ? '1º nível · Minhas indicações' : '2º nível · Indicações da equipe'}</dt>
        <dd className="event-sales-team-stat-amount">{number.format(asCount(level.units))}<small> unidades confirmadas</small></dd>
        <dd className="event-sales-team-stat-line">Promotores <strong>{number.format(level.people)}</strong></dd>
        <dd className="event-sales-team-stat-line">Meu bônus <strong>{eventSalesMoney(level.bonus)}</strong></dd>
      </div>)}
      <div className="event-sales-team-stat event-sales-team-stat-bonus">
        <dt><Coins size={17} aria-hidden="true"/>Meu bônus da equipe</dt>
        <dd className="event-sales-team-stat-amount">{eventSalesMoney(teamCents)}</dd>
        <dd className="event-sales-team-stat-line">1º nível <strong>{eventSalesMoney(levels[0].bonus)}</strong></dd>
        <dd className="event-sales-team-stat-line">2º nível <strong>{eventSalesMoney(levels[1].bonus)}</strong></dd>
      </div>
    </dl>
    {monthly && <dl className="event-sales-team-payment">
      <div><dt>Total de comissões</dt><dd>{eventSalesMoney(monthly.total_cents)}</dd></div>
      {monthly.pending_cents != null && <div><dt>Pendente</dt><dd>{eventSalesMoney(monthly.pending_cents)}</dd></div>}
      {monthly.available_cents != null && <div><dt>Disponível</dt><dd>{eventSalesMoney(monthly.available_cents)}</dd></div>}
      {monthly.paid_cents != null && <div><dt>Pago</dt><dd>{eventSalesMoney(monthly.paid_cents)}</dd></div>}
    </dl>}
    {(row.legacy_commissions?.own_cents>0||row.legacy_commissions?.bonus_cents>0) && <details className="event-sales-team-previous">
      <summary>Comissões das condições anteriores</summary>
      <p>Vendas próprias <strong>{eventSalesMoney(row.legacy_commissions.own_cents)}</strong> · Bônus da equipe <strong>{eventSalesMoney(row.legacy_commissions.bonus_cents)}</strong></p>
    </details>}
    {terms && <EventSalesMonthlyTerms terms={terms} ownBonusBps={bonusBps}/>}
    {monthly && terms?.rewards?.length > 0 && <MonthlyRewards rewards={terms.rewards} units={ownUnits}/>}
    {row.next_event_levels?.length>0 && <NextEventLevels levels={row.next_event_levels} units={asCount(row.next_event_progress_units)}/>}

    <div className="event-sales-team-roster">
      <h5>Promotores da minha equipe</h5>
      {members.length > 0 && <label className="event-sales-team-search">
        Buscar promotor
        <span><Search size={18} aria-hidden="true"/><input type="search" value={search} onChange={event => setSearch(event.target.value)} placeholder="Nome do promotor"/></span>
      </label>}
      {members.length === 0 && <p>Nenhum promotor indicado neste evento.</p>}
      {members.length > 0 && !branches.length && !matchingDetached.length && <p role="status">Nenhum promotor encontrado.</p>}
      <ul className="event-sales-team-branches">
        {branches.map(({ member, children }) => <li key={member.id}>
          <TeamMember member={member}/>
          {children.length > 0 && <details className="event-sales-team-branch" open={Boolean(searchText)}>
            <summary><ChevronDown size={16} aria-hidden="true"/>Indicações de {member.name}<span>{number.format(children.length)}</span></summary>
            <ul>{children.map(child => <li key={child.id}><TeamMember member={child}/></li>)}</ul>
          </details>}
        </li>)}
        {matchingDetached.map(member => <li key={member.id}><TeamMember member={member}/></li>)}
      </ul>
    </div>
  </section>
}
