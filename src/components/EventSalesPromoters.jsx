import {useEffect,useId,useState} from 'react'
import {UsersRound} from 'lucide-react'
import {eventSales,eventSalesLink,eventSalesMoney,eventSalesNetwork,eventSalesNetworkLink,commissionLabel} from '../services/eventSalesPromoters'
import {parseEventSalesPercent,validateEventSalesTiers} from '../utils/eventSalesTiers'
import {whatsappUrl} from '../utils/experience'
import EventSalesTicketPermissions from './EventSalesTicketPermissions'
import EventSalesMonthlyAdmin from './EventSalesMonthlyAdmin'
import EventSalesNetworkProgress from './EventSalesNetworkProgress'
import CommissionTierClipboard from './CommissionTierClipboard'
import './EventSalesPromoters.css'
export function SalesLink({url,label='Link de divulgação',copyLabel='Copiar link',whatsappText,hideLabel=false}){
 const [message,setMessage]=useState('')
 async function copyLink(){
  try{await navigator.clipboard.writeText(url);setMessage('Link copiado!')}
  catch{setMessage('Selecione e copie o endereço acima.')}
 }
 return <div className="event-sales-link">
  <label>{!hideLabel&&label}<input aria-label={hideLabel?label:undefined} readOnly value={url} onFocus={e=>e.target.select()}/></label>
  <div className="event-sales-link-actions">
   <button type="button" className="primary-small" onClick={copyLink}>{copyLabel}</button>
   {whatsappText&&<a className="ghost-btn" href={whatsappUrl(`${whatsappText}\n${url}`)} target="_blank" rel="noopener noreferrer">Compartilhar no WhatsApp</a>}
  </div>
  <p role="status">{message}</p>
 </div>
}

export function EventSalesAdminReferral({row}) {
 const headingId=useId()
 const label='Link de indicação de novos promotores'
 const url=row.active&&row.event_published!==false&&!row.event_archived?eventSalesNetworkLink(row.network_token):''

 return <section className="event-sales-admin-referral" aria-labelledby={headingId}>
  <h4 id={headingId}><UsersRound size={21} aria-hidden="true"/>{label} — faça sua equipe!</h4>
  {url?<>
   <p>Encaminhe este link a {row.invited_name}. As pessoas que entrarem por ele passam a integrar a equipe após aprovação e aceite do convite.</p>
   <SalesLink url={url} label={label} hideLabel copyLabel="Copiar link de indicação"
    whatsappText={`${row.invited_name}, este é seu link para indicar novos promotores para ${row.event_title}. Compartilhe com quem quiser convidar para sua equipe.`}/>
  </>:<p>O link fica disponível quando o cadastro de promotor estiver ativo e o evento estiver publicado e aberto.</p>}
  <EventSalesNetworkProgress row={row}/>
 </section>
}

const formatRate=bps=>(bps/100).toLocaleString('pt-BR')+'%'
const tierDraft=tiers=>tiers.map(tier=>({id:`tier-${tier.units}`,units:String(tier.units),rate:String(tier.rateBps/100).replace('.',',')}))

export function EventSalesTierTerms({tiers}) {
 if(!tiers?.length)return null
 return <div>
  <h3>Metas de comissão</h3>
  <ul>{tiers.map(tier=><li key={tier.units}>{formatRate(tier.rateBps)} a partir da {tier.units.toLocaleString('pt-BR')}ª unidade vendida</li>)}</ul>
  <p>A unidade que atinge a meta já recebe o novo percentual. Cancelamentos, estornos e pedidos em revisão saem da contagem e podem ajustar a comissão.</p>
 </div>
}

export function SalesFigures({row,showOverview=true}) {
 const monthly=row.monthly_commissions
 const tiers=monthly?[]:row.commission_tiers||[]
 const currentRate=tiers.findLast(tier=>tier.units<=row.tickets)?.rateBps||row.commission_value
 const nextTier=tiers.find(tier=>tier.units>row.tickets)
 return <>
  {showOverview&&<div className="event-sales-figures"><span>{monthly?'Ingressos confirmados no mês':'Ingressos confirmados'}<strong>{row.tickets}</strong></span><span>Vendas confirmadas<strong>{eventSalesMoney(row.sales_cents)}</strong></span><span>{monthly?'Comissão própria no mês':'Comissão apurada'}<strong>{eventSalesMoney(row.commission_cents)}</strong></span></div>}
  {showOverview&&monthly&&<p>Bônus do mês <strong>{eventSalesMoney(row.network_bonus_cents)}</strong></p>}
  {showOverview&&!monthly&&row.network_levels?.length>0&&<details className="event-sales-bonus">
   <summary>Bônus por indicar promotores • {eventSalesMoney(row.network_bonus_cents)}</summary>
   <ul>{row.network_levels.map(level=><li key={level.level}>
    {level.level===1?'1º nível · Promotores que indicou':'2º nível · Promotores indicados por eles'}
    {' · Vendas '}<strong>{eventSalesMoney(level.sales_cents)}</strong>
    {' · Bônus '}<strong>{eventSalesMoney(level.bonus_cents)}</strong>
   </li>)}</ul>
  </details>}
  {tiers.length>0&&<>
   <p>Faixa atual <strong>{formatRate(currentRate)}</strong>{nextTier&&<span> • Próxima meta em {nextTier.units.toLocaleString('pt-BR')} unidades para chegar a {formatRate(nextTier.rateBps)}</span>}</p>
   <details><summary>Ver faixas de comissão</summary><EventSalesTierTerms tiers={tiers}/></details>
  </>}
  <details><summary>{monthly?'Histórico dos pedidos do link':'Vendas e comissões'}</summary>{row.orders?.length?row.orders.map(order=><p key={order.id}>Pedido {order.id.slice(0,8)} • {new Date(order.createdAt).toLocaleString('pt-BR')}<br/>{({approved:'Confirmado',pending:'Aguardando pagamento',cancelled:'Cancelado',refunded:'Estornado'})[order.status]||order.status} • {order.quantity} ingresso(s){!monthly&&' • Comissão de '+eventSalesMoney(order.commissionCents)}</p>):<p>Nenhuma venda atribuída a este link.</p>}</details>
 </>
}

function TierFields({rows,onChange,validate,disabled}){
 function addTier(){
  const tier={id:crypto.randomUUID(),units:'',rate:''}
  onChange(current=>[...current,tier])
 }
 function updateTier(id,field,value){
  onChange(current=>current.map(tier=>tier.id===id?{...tier,[field]:value}:tier))
 }
 function applyTiers(pastedRows){
  const nextRows=pastedRows.map(({units,rate})=>({id:crypto.randomUUID(),units,rate}))
  onChange(()=>nextRows)
 }
 return <fieldset className="event-sales-tier-editor" disabled={disabled}>
  <legend>Faixas de comissão (opcional)</legend>
  <p>Informe a quantidade de unidades e o percentual de cada faixa, ambos em ordem crescente. O novo percentual vale a partir da unidade que atinge a meta.</p>
  <CommissionTierClipboard rows={rows} onApply={applyTiers} validate={validate} disabled={disabled}/>
  {rows.map((tier,index)=><div className="event-sales-tier-row" role="group" aria-label={`Faixa ${index+1}`} key={tier.id}>
   <label>A partir de (unidades)<input required inputMode="numeric" value={tier.units} onChange={e=>updateTier(tier.id,'units',e.target.value)}/></label>
   <label>Comissão da faixa (%)<input required inputMode="decimal" value={tier.rate} onChange={e=>updateTier(tier.id,'rate',e.target.value)}/></label>
   <button type="button" className="ghost-btn" aria-label={`Remover faixa ${index+1}`} onClick={()=>onChange(current=>current.filter(row=>row.id!==tier.id))}>Remover faixa</button>
  </div>)}
  <button type="button" className="ghost-btn" onClick={addTier}>+ Adicionar faixa</button>
 </fieldset>
}

function PromoterTierChanges({eventId,row,onReload,disabled}){
 const [draft,setDraft]=useState(null)
 const [busy,setBusy]=useState(false)
 const [notice,setNotice]=useState('')
 const [error,setError]=useState('')
 const [needsReload,setNeedsReload]=useState(false)
 const pending=row.pending_tier_change

 function openEditor(){
  const tiers=pending?.tiers||row.commission_tiers||[]
  setDraft({
   rows:tierDraft(tiers),
   expectedRevision:row.tier_revision??null,
   expectedProposal:pending?.id??null,
  })
  setError('');setNotice('')
 }

 async function reload(){
  try{await onReload();setNeedsReload(false)}
  catch{setNeedsReload(true);setError('Não foi possível atualizar as faixas. Tente carregar os dados novamente.')}
 }

 async function mutate(action,payload,success){
  setBusy(true);setError('');setNotice('')
  try{
   await eventSales(action,{eventId,id:row.id,...payload})
   setDraft(null);setNotice(success)
   await reload()
  }catch(err){setError(err.message)}
  finally{setBusy(false)}
 }

 function submit(event){
  event.preventDefault()
  if(busy||disabled||needsReload)return
  try{
   const tiers=validateEventSalesTiers(draft.rows,row.commission_value)
   void mutate('propose_tiers',{tiers,expectedRevision:draft.expectedRevision,expectedProposal:draft.expectedProposal},'Proposta enviada. Aguardando aceite do promotor.')
  }catch(err){setError(err.message)}
 }

 return <div className="event-sales-tier-changes">
  {pending&&<div className="event-sales-tier-pending">
   <p><strong>Alteração de faixas aguardando aceite</strong></p>
   {pending.tiers.length?<details><summary>Ver proposta enviada</summary><EventSalesTierTerms tiers={pending.tiers}/></details>:<p>A proposta mantém apenas a comissão inicial para as próximas vendas.</p>}
  </div>}
  {notice&&<p role="status">{notice}</p>}
  {error&&<p className="auth-error" role="alert">{error}</p>}
  {needsReload?<button type="button" className="ghost-btn" disabled={busy||disabled} onClick={()=>{setBusy(true);setError('');void reload().finally(()=>setBusy(false))}}>Atualizar faixas</button>:
   draft?<form onSubmit={submit} aria-label="Editar faixas de comissão">
    <h3>Editar faixas</h3>
    {row.monthly_agreement&&<p>Estas faixas valem para o promotor fora das condições mensais do evento.</p>}
    <p>Comissão inicial <strong>{formatRate(row.commission_value)}</strong>. As novas faixas valem para vendas confirmadas após o aceite. O total de vendas já confirmadas entra na contagem das metas.</p>
    <TierFields rows={draft.rows} onChange={update=>setDraft(current=>({...current,rows:update(current.rows)}))}
     validate={pastedRows=>validateEventSalesTiers(pastedRows,row.commission_value)} disabled={busy||disabled}/>
    {draft.rows.length===0&&<p>Sem faixas, as próximas vendas recebem a comissão inicial após o aceite.</p>}
    <div className="event-sales-tier-actions">
     <button className="primary-small" disabled={busy||disabled}>{busy?'Enviando…':'Enviar proposta'}</button>
     <button type="button" className="ghost-btn" disabled={busy||disabled} onClick={()=>{setDraft(null);setError('')}}>Cancelar edição</button>
    </div>
   </form>:
   <div className="event-sales-tier-actions">
    <button type="button" className="ghost-btn" disabled={busy||disabled} onClick={openEditor}>Editar faixas</button>
    {pending&&<button type="button" className="ghost-btn" disabled={busy||disabled} onClick={()=>mutate('withdraw_tier_change',{revisionId:pending.id},'Proposta retirada.')}>Retirar proposta</button>}
   </div>}
 </div>
}

export default function EventSalesPromoters({event,isPrimaryAdmin=false}){
 const [rows,setRows]=useState([]),[error,setError]=useState(''),[loading,setLoading]=useState(true),[available,setAvailable]=useState(false),[busy,setBusy]=useState(false),[name,setName]=useState(''),[mode,setMode]=useState('percent'),[value,setValue]=useState(''),[invite,setInvite]=useState(''),[search,setSearch]=useState('')
 const [tierRows,setTierRows]=useState([])
 const [requests,setRequests]=useState([])
 const [requestError,setRequestError]=useState('')
 const [selectedRequest,setSelectedRequest]=useState(null)
 const [requestNotice,setRequestNotice]=useState('')
 const percentage=mode==='percent'
 useEffect(()=>{let live=true;eventSales('list',{eventId:event.id}).then(data=>{if(live){setRows(data||[]);setAvailable(true)}}).catch(e=>{if(live)setError(e.message)}).finally(()=>{if(live)setLoading(false)});return()=>{live=false}},[event.id])
 useEffect(()=>{
  let live=true
  eventSalesNetwork('list_requests',{eventId:event.id})
   .then(data=>{if(live)setRequests(data||[])})
   .catch(err=>{if(live&&!isMissingNetworkApi(err))setRequestError('Não foi possível carregar os pedidos de indicação.')})
  return()=>{live=false}
 },[event.id])
 async function reloadPromoters(){setRows(await eventSales('list',{eventId:event.id}))}
 function selectRequest(request){
  const commission=request?.inherited_commission
  setSelectedRequest(request)
  setName(request?.name||'')
  setMode(commission?.mode||'percent')
  setValue(commission ? String(commission.value/100) : '')
  setTierRows(tierDraft(commission?.tiers||[]))
  setError('')
  setInvite('')
  setRequestNotice('')
 }
 async function create(e){
  e.preventDefault()
  setBusy(true);setError('');setInvite('')
  try{
   const amount=percentage?parseEventSalesPercent(value):Math.round(Number(value.replace(',','.'))*100)
   if(!name.trim()||!Number.isSafeInteger(amount)||amount<=0||amount>2147483647)throw Error('Informe o nome e uma comissão válida.')
   const tiers=percentage?validateEventSalesTiers(tierRows.map(({units,rate})=>({units,rate})),amount):[]
   const payload={eventId:event.id,name:name.trim(),mode,value:amount}
   if(tiers.length)payload.tiers=tiers
   if(selectedRequest){
    const commission=selectedRequest.inherited_commission
    const inherits=commission?.mode===mode&&commission.value===amount&&commission.tiers.length===tiers.length
     &&tiers.every((tier,index)=>tier.units===commission.tiers[index].units&&tier.rateBps===commission.tiers[index].rateBps)
    await eventSalesNetwork('approve_request',{
     ...(inherits?{eventId:event.id,expectedCommission:commission}:payload),requestId:selectedRequest.id,
    })
    setRequests(current=>current.filter(request=>request.id!==selectedRequest.id))
    setSelectedRequest(null)
    setRequestNotice('Convite liberado. A pessoa pode conferir e aceitar as condições pelo link da indicação.')
   }else{
    const data=await eventSales(tiers.length?'create_tiered':'create',payload)
    setInvite(location.origin+'/convite-divulgador/'+data.invite)
   }
   setName('');setValue('');setTierRows([])
   await reloadPromoters()
  }catch(err){setError(err.message)}
  finally{setBusy(false)}
 }
 async function toggle(row){
  setBusy(true);setError('')
  try{await eventSales('toggle',{eventId:event.id,id:row.id,active:!row.active});await reloadPromoters()}
  catch(err){setError(err.message)}
  finally{setBusy(false)}
 }
 return <section className="admin-panel event-sales">
  <h2>Promotores deste evento</h2>
  <p>Convide sua equipe para divulgar <strong>{event.title}</strong>. Cada pessoa recebe um link exclusivo após cadastrar-se e aceitar as condições.</p>
  <p>O organizador paga as comissões manualmente. Consulte a comissão apurada e confira os pagamentos já feitos antes de acertar o valor com o promotor.</p>
  {error&&<p className="auth-error" role="alert">{error}</p>}
  {requestError&&<p className="auth-error" role="alert">{requestError}</p>}
  {requestNotice&&<p role="status">{requestNotice}</p>}
  {isPrimaryAdmin&&<><EventSalesTicketPermissions event={event} promoters={rows}/><EventSalesMonthlyAdmin eventId={event.id}/></>}
  {requests.length>0&&<section className="event-sales-tier-editor" aria-labelledby="event-sales-network-requests">
   <h3 id="event-sales-network-requests">Pedidos de promotores indicados</h3>
   <p>Ao preparar o convite, confira a comissão e as faixas de quem fez a indicação. Você pode personalizar as condições para o novo promotor antes de liberar o convite.</p>
   <ul>{requests.map(request=><li key={request.id} className="event-sales-network-request">
    <span><strong>{request.name}</strong> · Indicado por {request.referrer_name}</span>
    <button className="ghost-btn" type="button" disabled={busy} onClick={()=>selectRequest(request)}>Preparar convite</button>
   </li>)}</ul>
  </section>}
  <form onSubmit={create}>
   {selectedRequest&&<p role="status">
    Convite para {selectedRequest.name}, indicação de {selectedRequest.referrer_name}.{' '}
    {selectedRequest.inherited_commission&&'O formulário foi preenchido com as condições vigentes de quem indicou. Você pode editar os campos abaixo.'}{' '}
    <button type="button" className="ghost-btn" disabled={busy} onClick={()=>selectRequest(null)}>Cancelar seleção</button>
   </p>}
   <div className="form-grid">
    <label>Nome do promotor<input required minLength={2} maxLength={120} value={name} onChange={e=>setName(e.target.value)} readOnly={Boolean(selectedRequest)} placeholder="Ex.: Bruno"/></label>
    <label>Tipo de comissão<select value={mode} onChange={e=>setMode(e.target.value)}><option value="percent">Percentual sobre ingressos</option><option value="fixed">Valor fixo por ingresso</option></select></label>
    {percentage?<label>Comissão (%)<input required inputMode="decimal" value={value} onChange={e=>setValue(e.target.value)}/></label>:<label>Comissão por ingresso (R$)<input required type="number" min="0.01" step="0.01" value={value} onChange={e=>setValue(e.target.value)}/></label>}
   </div>
   <p>Percentual calculado sobre o valor dos ingressos após descontos, sem taxa da plataforma. O valor fixo é por unidade vendida. Uma mesa ou camarote corresponde a uma unidade. A comissão é limitada ao valor líquido dos ingressos do pedido.</p>
   {percentage&&<TierFields rows={tierRows} onChange={setTierRows}
    validate={pastedRows=>validateEventSalesTiers(pastedRows,value.trim()?parseEventSalesPercent(value):0)} disabled={busy}/>}
   <button className="primary-small" disabled={busy||loading||!available}>{busy?'Preparando...':selectedRequest?'Liberar convite da indicação':'Gerar convite do promotor'}</button>
  </form>
  {invite&&<SalesLink url={invite} label="Convite para cadastrar o promotor"/>}
  <label>Pesquisar promotor<input type="search" value={search} onChange={e=>setSearch(e.target.value)}/></label>
  {loading?<p>Carregando equipe...</p>:rows.filter(r=>r.invited_name.toLowerCase().includes(search.toLowerCase())).map(row=>{
   const salesUrl=row.registered&&row.active?eventSalesLink(row.event_slug||row.event_id,row.referral_secret):''
   return <details className="event-sales-person" key={row.id}>
    <summary><strong>{row.invited_name}</strong> • {row.registered?'Cadastrado':'Convite pendente'} • Comissão apurada de {eventSalesMoney(row.commission_cents)}</summary>
    <p>{row.monthly_agreement?'Programa mensal · '+(row.monthly_agreement.accepted?'Aceito':'Aguardando aceite'):commissionLabel(row)} • {row.active?'Indicações ativadas':'Indicações desativadas'}</p>
    {!row.registered&&row.invite_secret&&<SalesLink url={location.origin+'/convite-divulgador/'+row.invite_secret} label="Convite para cadastro"/>}
    {salesUrl&&<SalesLink url={salesUrl} label="Link de vendas" copyLabel="Copiar link de vendas"/>}
    {row.registered&&<EventSalesAdminReferral row={row}/>}
    {row.active&&row.registered&&(row.event_published===false||row.event_archived)&&<p>O link de vendas fica disponível enquanto o evento estiver publicado e aberto.</p>}
    <SalesFigures row={row}/>
    {row.registered&&row.commission_mode==='percent'&&<PromoterTierChanges eventId={event.id} row={row} onReload={reloadPromoters} disabled={busy}/>}
    <button className="ghost-btn" disabled={busy} onClick={()=>toggle(row)}>{row.active?'Desativar novas indicações':'Ativar indicações'}</button>
   </details>
  })}
  <p>Somente pedidos confirmados e sem revisão geram comissão. Cancelamentos e estornos retiram o valor da apuração. Desativar o link impede novas indicações e preserva o histórico.</p>
 </section>
}

const isMissingNetworkApi=error=>/PGRST202|Could not find the function/.test(error.code+' '+error.message)
