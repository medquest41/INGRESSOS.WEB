import { useEffect, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { useAuth } from '../store/AuthStore'
import { eventSales, eventSalesLink, inviteInfo, commissionLabel } from '../services/eventSalesPromoters'
import { EventSalesTierTerms, SalesFigures, SalesLink } from '../components/EventSalesPromoters'
import EventSalesNetwork from '../components/EventSalesNetwork'
import EventSalesTierProposal from '../components/EventSalesTierProposal'
import EventSalesTeam, { EventSalesMonthlyTerms, EventSalesStartingRate } from '../components/EventSalesTeam'

function EventPromoterInvite({ info, secret, destination, member, registered, onJoin }) {
  const [accepted, setAccepted] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const agreement = info.monthlyAgreement
  const initialCommission = commissionLabel({ commission_mode: info.mode, commission_value: info.value, commission_tiers: info.tiers })

  async function join(event) {
    event.preventDefault()
    if (!accepted || busy) return
    setBusy(true)
    setError('')
    try {
      await eventSales('join', {
        secret,
        accepted: true,
        ...(info.acceptanceTerms ? { acceptanceTerms: info.acceptanceTerms } : {}),
        ...(agreement ? {
          monthlyPolicyId: agreement.id,
          monthlyTerms: agreement.terms,
          ...(agreement.startingRateBps != null ? { expectedStartingRateBps: agreement.startingRateBps } : {}),
          ...(agreement.bonusBps != null ? { expectedBonusBps: agreement.bonusBps } : {}),
        } : {}),
      })
      onJoin()
    } catch (err) {
      setAccepted(false)
      setError(err.message)
    } finally {
      setBusy(false)
    }
  }

  return <section className="admin-panel">
    <h2>{info.name}, divulgue {info.eventTitle}</h2>
    {agreement ? <>
      <EventSalesStartingRate rateBps={agreement.startingRateBps} bonusBps={agreement.bonusBps} levelName={agreement.levelName}/>
      <EventSalesMonthlyTerms terms={agreement.terms} ownBonusBps={agreement.bonusBps || 0} open/>
      <details><summary>Comissão fora do programa mensal</summary><p>{initialCommission}.</p><EventSalesTierTerms tiers={info.tiers}/></details>
    </> : <><p>Comissão de {initialCommission}.</p><EventSalesTierTerms tiers={info.tiers}/></>}
    <p>O organizador é responsável pelo pagamento. Pedidos cancelados, estornados, em revisão ou compras feitas pela sua própria conta não geram comissão. Uma mesa ou camarote conta como uma unidade.</p>
    {registered ? <p>Você já está cadastrado neste evento. Seu painel aparece abaixo.</p>
      : !member ? <>
        <Link className="primary-small" to={'/login?cadastro=1&returnTo='+encodeURIComponent(destination)}>Criar minha conta</Link>{' '}
        <Link className="ghost-btn" to={'/login?returnTo='+encodeURIComponent(destination)}>Já tenho conta — entrar</Link>
      </> : info.available ? <form onSubmit={join}>
        <label className="check16">
          <input type="checkbox" checked={accepted} disabled={busy} onChange={event=>setAccepted(event.target.checked)}/>
          Li e aceito as condições e a comissão de divulgação deste evento.
        </label>
        {error&&<p role="alert" className="auth-error">{error}</p>}
        <button className="primary-small" disabled={!accepted||busy}>Aceitar convite e gerar meu link</button>
      </form> : <p>Convite desativado.</p>}
  </section>
}

export default function EventSalesPortal() {
  const { secret } = useParams()
  const { currentUser } = useAuth()
  const member = currentUser?.guest ? null : currentUser
  const [snapshot, setSnapshot] = useState(null)
  const [revision, setRevision] = useState(0)
  const query = [secret, member?.id, revision].join(':')
  const loggedIn = Boolean(member?.id)
  const destination = secret ? '/convite-divulgador/'+secret : '/minhas-divulgacoes'

  useEffect(() => {
    let live = true
    Promise.all([secret ? inviteInfo(secret) : null, loggedIn ? eventSales('mine') : []])
      .then(([info, rows]) => { if(live)setSnapshot({query,info,rows:rows||[]}) })
      .catch(error => { if(live)setSnapshot({query,error:error.message}) })
    return () => { live = false }
  }, [secret, loggedIn, query])

  const refresh = () => setRevision(value => value+1)
  const loaded = snapshot?.query === query
  const info = loaded ? snapshot.info : null
  const rows = loaded ? snapshot.rows || [] : []

  return <main className="institutional16 event-sales">
    <Link to="/eventos">← Eventos</Link>
    <h1>Minha divulgação de eventos</h1>
    <p>Acompanhe os eventos que você divulga. Este painel é separado do programa de promotores da plataforma.</p>
    {!loaded ? <p role="status">Carregando...</p> : snapshot.error ? <p role="alert" className="auth-error">{snapshot.error}</p> : <>
      {secret && (info
        ? <EventPromoterInvite key={query+':'+(info.monthlyAgreement?.id||'')} info={info} secret={secret} destination={destination} member={member}
          registered={rows.some(row=>row.event_id===info.eventId)} onJoin={refresh}/>
        : <p>Convite indisponível.</p>)}
      {!secret && !member && <Link to={'/login?returnTo='+encodeURIComponent(destination)}>Entrar para ver minhas divulgações</Link>}
      {rows.map(row => {
        const salesUrl = row.active ? eventSalesLink(row.event_slug||row.event_id,row.referral_secret) : ''
        const showTeam = Array.isArray(row.network_members)||row.monthly_commissions||row.monthly_agreement
        const licenseListId = showTeam ? `meus-licenciados-${row.id}` : undefined
        return <section className="admin-panel" key={row.id}>
          <h2>{row.event_title}</h2>
          <p>{!row.monthly_terms&&`${commissionLabel(row)} • `}{row.active?'Ativo':'Novas indicações desativadas'}</p>
          {salesUrl&&<SalesLink url={salesUrl} whatsappText={`Bora para ${row.event_title}? Veja os ingressos disponíveis pelo link.`}/>}
          <EventSalesNetwork row={row} licenseListId={licenseListId}/>
          {showTeam&&<EventSalesTeam row={row} onRefresh={refresh} licenseListId={licenseListId}/>}
          <SalesFigures row={row} showOverview={!showTeam}/>
          {row.pending_tier_change&&<EventSalesTierProposal key={row.pending_tier_change.id} row={row} onRefresh={refresh}/>}
          <Link className="ghost-btn" to={'/promotores?'+new URLSearchParams({event:row.event_id})}>Ver no meu painel</Link>
        </section>
      })}
      {member && !secret && rows.length===0 && <p>Você ainda não participa da divulgação de eventos. Peça o convite ao organizador.</p>}
    </>}
  </main>
}
