import {useEffect,useState} from 'react'
import {eventSales,eventSalesLink,eventSalesMoney,commissionLabel} from '../services/eventSalesPromoters'
import {parseEventSalesPercent,validateEventSalesTiers} from '../utils/eventSalesTiers'
import './EventSalesPromoters.css'
export function SalesLink({url,label='Link de divulgação',copyLabel='Copiar link'}){
 const [message,setMessage]=useState('')
 async function copyLink(){
  try{await navigator.clipboard.writeText(url);setMessage('Link copiado!')}
  catch{setMessage('Selecione e copie o endereço acima.')}
 }
 return <div className="event-sales-link">
  <label>{label}<input readOnly value={url} onFocus={e=>e.target.select()}/></label>
  <button type="button" className="primary-small" onClick={copyLink}>{copyLabel}</button>
  <p role="status">{message}</p>
 </div>
}
const formatRate=bps=>(bps/100).toLocaleString('pt-BR')+'%'

export function EventSalesTierTerms({tiers}) {
 if(!tiers?.length)return null
 return <div>
  <h3>Metas de comissão</h3>
  <ul>{tiers.map(tier=><li key={tier.units}>{formatRate(tier.rateBps)} a partir da {tier.units.toLocaleString('pt-BR')}ª unidade vendida</li>)}</ul>
  <p>A unidade que atinge a meta já recebe o novo percentual. Cancelamentos, estornos e pedidos em revisão saem da contagem e podem ajustar a comissão.</p>
 </div>
}

export function SalesFigures({row}) {
 const tiers=row.commission_tiers||[]
 const currentRate=tiers.findLast(tier=>tier.units<=row.tickets)?.rateBps||row.commission_value
 const nextTier=tiers.find(tier=>tier.units>row.tickets)
 return <>
  <div className="event-sales-figures"><span>Ingressos confirmados<strong>{row.tickets}</strong></span><span>Vendas confirmadas<strong>{eventSalesMoney(row.sales_cents)}</strong></span><span>Comissão apurada<strong>{eventSalesMoney(row.commission_cents)}</strong></span></div>
  {tiers.length>0&&<>
   <p>Faixa atual <strong>{formatRate(currentRate)}</strong>{nextTier&&<span> • Próxima meta em {nextTier.units.toLocaleString('pt-BR')} unidades para chegar a {formatRate(nextTier.rateBps)}</span>}</p>
   <details><summary>Ver faixas de comissão</summary><EventSalesTierTerms tiers={tiers}/></details>
  </>}
  <details><summary>Vendas e comissões</summary>{row.orders?.length?row.orders.map(order=><p key={order.id}>Pedido {order.id.slice(0,8)} • {new Date(order.createdAt).toLocaleString('pt-BR')}<br/>{({approved:'Confirmado',pending:'Aguardando pagamento',cancelled:'Cancelado',refunded:'Estornado'})[order.status]||order.status} • {order.quantity} ingresso(s) • Comissão: {eventSalesMoney(order.commissionCents)}</p>):<p>Nenhuma venda atribuída a este link.</p>}</details>
 </>
}
export default function EventSalesPromoters({event}){
 const [rows,setRows]=useState([]),[error,setError]=useState(''),[loading,setLoading]=useState(true),[available,setAvailable]=useState(false),[busy,setBusy]=useState(false),[name,setName]=useState(''),[mode,setMode]=useState('percent'),[value,setValue]=useState(''),[invite,setInvite]=useState(''),[search,setSearch]=useState('')
 const [tierRows,setTierRows]=useState([])
 const percentage=mode==='percent'
 useEffect(()=>{let live=true;eventSales('list',{eventId:event.id}).then(data=>{if(live){setRows(data||[]);setAvailable(true)}}).catch(e=>{if(live)setError(e.message)}).finally(()=>{if(live)setLoading(false)});return()=>{live=false}},[event.id])
 function addTier(){
  const tier={id:crypto.randomUUID(),units:'',rate:''}
  setTierRows(current=>[...current,tier])
 }
 function updateTier(id,field,value){
  setTierRows(current=>current.map(tier=>tier.id===id?{...tier,[field]:value}:tier))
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
   const data=await eventSales(tiers.length?'create_tiered':'create',payload)
   setInvite(location.origin+'/convite-divulgador/'+data.invite)
   setRows(await eventSales('list',{eventId:event.id}))
   setName('');setValue('');setTierRows([])
  }catch(err){setError(err.message)}
  finally{setBusy(false)}
 }
 async function toggle(row){
  setBusy(true);setError('')
  try{await eventSales('toggle',{eventId:event.id,id:row.id,active:!row.active});setRows(await eventSales('list',{eventId:event.id}))}
  catch(err){setError(err.message)}
  finally{setBusy(false)}
 }
 return <section className="admin-panel event-sales">
  <h2>Promotores deste evento</h2>
  <p>Convide sua equipe para divulgar <strong>{event.title}</strong>. Cada pessoa recebe um link exclusivo após cadastrar-se e aceitar as condições.</p>
  <p>O organizador paga as comissões manualmente. Consulte a comissão apurada e confira os pagamentos já feitos antes de acertar o valor com o promotor.</p>
  {error&&<p className="auth-error" role="alert">{error}</p>}
  <form onSubmit={create}>
   <div className="form-grid">
    <label>Nome do promotor<input required minLength={2} maxLength={120} value={name} onChange={e=>setName(e.target.value)} placeholder="Ex.: Bruno"/></label>
    <label>Tipo de comissão<select value={mode} onChange={e=>setMode(e.target.value)}><option value="percent">Percentual sobre ingressos</option><option value="fixed">Valor fixo por ingresso</option></select></label>
    {percentage?<label>Comissão (%)<input required inputMode="decimal" value={value} onChange={e=>setValue(e.target.value)}/></label>:<label>Comissão por ingresso (R$)<input required type="number" min="0.01" step="0.01" value={value} onChange={e=>setValue(e.target.value)}/></label>}
   </div>
   <p>Percentual calculado sobre o valor dos ingressos após descontos, sem taxa da plataforma. O valor fixo é por unidade vendida. Uma mesa ou camarote corresponde a uma unidade. A comissão é limitada ao valor líquido dos ingressos do pedido.</p>
   {percentage&&<fieldset className="event-sales-tier-editor" disabled={busy}>
    <legend>Faixas de comissão (opcional)</legend>
    <p>Informe a quantidade de unidades e o percentual de cada faixa, ambos em ordem crescente. O novo percentual vale a partir da unidade que atinge a meta.</p>
    {tierRows.map((tier,index)=><div className="event-sales-tier-row" role="group" aria-label={`Faixa ${index+1}`} key={tier.id}>
     <label>A partir de (unidades)<input required inputMode="numeric" value={tier.units} onChange={e=>updateTier(tier.id,'units',e.target.value)}/></label>
     <label>Comissão da faixa (%)<input required inputMode="decimal" value={tier.rate} onChange={e=>updateTier(tier.id,'rate',e.target.value)}/></label>
     <button type="button" className="ghost-btn" aria-label={`Remover faixa ${index+1}`} onClick={()=>setTierRows(current=>current.filter(row=>row.id!==tier.id))}>Remover faixa</button>
    </div>)}
    <button type="button" className="ghost-btn" onClick={addTier}>+ Adicionar faixa</button>
   </fieldset>}
   <button className="primary-small" disabled={busy||loading||!available}>{busy?'Preparando...':'Gerar convite do promotor'}</button>
  </form>
  {invite&&<SalesLink url={invite} label="Convite para cadastrar o promotor"/>}
  <label>Pesquisar promotor<input type="search" value={search} onChange={e=>setSearch(e.target.value)}/></label>
  {loading?<p>Carregando equipe...</p>:rows.filter(r=>r.invited_name.toLowerCase().includes(search.toLowerCase())).map(row=>{
   const salesUrl=row.registered&&row.active?eventSalesLink(row.event_slug||row.event_id,row.referral_secret):''
   return <details className="event-sales-person" key={row.id}>
    <summary><strong>{row.invited_name}</strong> • {row.registered?'Cadastrado':'Convite pendente'} • Comissão apurada de {eventSalesMoney(row.commission_cents)}</summary>
    <p>{commissionLabel(row)} • {row.active?'Indicações ativadas':'Indicações desativadas'}</p>
    {!row.registered&&row.invite_secret&&<SalesLink url={location.origin+'/convite-divulgador/'+row.invite_secret} label="Convite para cadastro"/>}
    {salesUrl&&<SalesLink url={salesUrl} label="Link de vendas" copyLabel="Copiar link de vendas"/>}
    {row.active&&row.registered&&(row.event_published===false||row.event_archived)&&<p>O link de vendas fica disponível enquanto o evento estiver publicado e aberto.</p>}
    <SalesFigures row={row}/>
    <button className="ghost-btn" disabled={busy} onClick={()=>toggle(row)}>{row.active?'Desativar novas indicações':'Ativar indicações'}</button>
   </details>
  })}
  <p>Somente pedidos confirmados e sem revisão geram comissão. Cancelamentos e estornos retiram o valor da apuração. Desativar o link impede novas indicações e preserva o histórico.</p>
 </section>
}
