import { useEffect, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { eventSalesNetwork, eventSalesNetworkInfo, eventSalesNetworkLink } from '../services/eventSalesPromoters'
import { useAuth } from '../store/AuthStore'
import { loginPath } from '../utils/authReturn'
import '../components/EventSalesPromoters.css'

export default function EventSalesNetworkInvite() {
  const { token } = useParams()
  const { currentUser, loading } = useAuth()
  const member = currentUser?.guest ? null : currentUser
  const validLink = Boolean(eventSalesNetworkLink(token))

  return <main className="institutional16 event-sales">
    <Link to="/eventos">← Eventos</Link>
    <h1>Divulgue este evento</h1>
    {loading
      ? <p role="status">Verificando seu acesso…</p>
      : validLink
        ? <NetworkApplication key={`${token}:${member?.id || ''}`} token={token} member={member}/>
        : <p>Link de indicação indisponível.</p>}
  </main>
}

function NetworkApplication({ token, member }) {
  const [snapshot, setSnapshot] = useState(null)
  const [revision, setRevision] = useState(0)
  const [name, setName] = useState(member?.name || '')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const memberId = member?.id
  const destination = `/indicacao-promotor/${token}`

  useEffect(() => {
    let active = true
    async function load() {
      try {
        const info = await eventSalesNetworkInfo(token)
        if (!active) return
        const request = memberId && info ? await eventSalesNetwork('status', { token }) : null
        if (active) setSnapshot({ info, request })
      } catch (err) {
        if (active) setError(err.message || 'Não foi possível consultar esta indicação.')
      }
    }
    void load()
    return () => { active = false }
  }, [memberId, revision, token])

  function refreshStatus() {
    setError('')
    setSnapshot(null)
    setRevision(value => value + 1)
  }

  async function submit(event) {
    event.preventDefault()
    if (busy) return
    const applicantName = name.trim()
    if (applicantName.length < 2 || applicantName.length > 120) {
      setError('Informe seu nome com 2 a 120 caracteres.')
      return
    }
    setError('')
    setBusy(true)
    try {
      const request = await eventSalesNetwork('request', { token, name: applicantName })
      if (request?.status) setSnapshot(current => ({ ...current, request }))
      else refreshStatus()
    } catch (err) {
      setError(err.message || 'Não foi possível enviar sua solicitação.')
    } finally {
      setBusy(false)
    }
  }

  const { info, request } = snapshot || {}
  const canRequest = info?.available && request?.status === 'none'
  const loginUrl = loginPath(destination)

  return <section className="admin-panel">
    {error && <p className="auth-error" role="alert">{error}</p>}
    {!snapshot && (error
      ? <button className="ghost-btn" type="button" onClick={refreshStatus}>Tentar novamente</button>
      : <p role="status">Consultando a indicação…</p>)}
    {snapshot && !info && <p>Link de indicação indisponível.</p>}
    {info && <>
      <h2>{info.eventTitle}</h2>
      <p>{info.promoterName} indicou você para divulgar este evento. O organizador analisa sua solicitação e apresenta as condições da sua comissão no convite.</p>
      {(info.available || request?.status === 'pending' || request?.status === 'approved') && <p>Se o organizador aprovar esta indicação, suas vendas confirmadas podem gerar um bônus de 0,5% em até dois níveis de indicação. O bônus é separado da sua comissão e calculado sobre o valor dos ingressos após descontos, sem a taxa da plataforma.</p>}
      {!memberId && (info.available ? <div>
        <Link className="primary-small" to={`${loginUrl}&cadastro=1`}>Criar minha conta</Link>{' '}
        <Link className="ghost-btn" to={loginUrl}>Já tenho conta — entrar</Link>
      </div> : <p>Esta indicação está indisponível para novas solicitações.</p>)}
      {memberId && request?.status === 'none' && !info.available && <p>Esta indicação está indisponível para novas solicitações.</p>}
      {canRequest && <form onSubmit={submit}>
        <label>Seu nome como promotor<input autoComplete="name" minLength={2} maxLength={120} required value={name} onChange={event => setName(event.target.value)}/></label>
        <button className="primary-small" disabled={busy}>{busy ? 'Enviando…' : 'Solicitar participação'}</button>
      </form>}
      {request?.status === 'pending' && <>
        <p role="status">Solicitação enviada. Aguarde a aprovação do organizador.</p>
        <button className="ghost-btn" type="button" onClick={refreshStatus}>Atualizar status</button>
      </>}
      {request?.status === 'approved' && <>
        <p role="status">Sua solicitação foi aprovada. Confira e aceite as condições de divulgação para começar.</p>
        {request.invite
          ? <Link className="primary-small" to={`/convite-divulgador/${encodeURIComponent(request.invite)}`}>Ver convite e condições</Link>
          : <button className="ghost-btn" type="button" onClick={refreshStatus}>Atualizar status</button>}
      </>}
      {request?.status === 'registered' && <>
        <p role="status">Você já está cadastrado para divulgar este evento.</p>
        <Link className="primary-small" to={`/promotores?${new URLSearchParams({ event: info.eventId })}`}>Ver no meu painel</Link>
      </>}
    </>}
  </section>
}
