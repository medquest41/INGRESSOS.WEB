import {useEffect,useState} from 'react'
import {eventSales,eventSalesLink,eventSalesMoney,commissionLabel} from '../services/eventSalesPromoters'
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
export function SalesFigures({row}){return <><div className="event-sales-figures"><span>Ingressos confirmados<strong>{row.tickets}</strong></span><span>Vendas confirmadas<strong>{eventSalesMoney(row.sales_cents)}</strong></span><span>Comissão apurada<strong>{eventSalesMoney(row.commission_cents)}</strong></span></div><details><summary>Vendas e comissões</summary>{row.orders?.length?row.orders.map(order=><p key={order.id}>Pedido {order.id.slice(0,8)} • {new Date(order.createdAt).toLocaleString('pt-BR')}<br/>{({approved:'Confirmado',pending:'Aguardando pagamento',cancelled:'Cancelado',refunded:'Estornado'})[order.status]||order.status} • {order.quantity} ingresso(s) • Comissão: {eventSalesMoney(order.commissionCents)}</p>):<p>Nenhuma venda atribuída a este link.</p>}</details></>}
export default function EventSalesPromoters({event}){
 const [rows,setRows]=useState([]),[error,setError]=useState(''),[loading,setLoading]=useState(true),[available,setAvailable]=useState(false),[busy,setBusy]=useState(false),[name,setName]=useState(''),[mode,setMode]=useState('percent'),[value,setValue]=useState(''),[invite,setInvite]=useState(''),[search,setSearch]=useState('')
 useEffect(()=>{let live=true;eventSales('list',{eventId:event.id}).then(data=>{if(live){setRows(data||[]);setAvailable(true)}}).catch(e=>{if(live)setError(e.message)}).finally(()=>{if(live)setLoading(false)});return()=>{live=false}},[event.id])
 async function create(e){e.preventDefault();setBusy(true);setError('');setInvite('');try{const amount=Math.round(Number(value.replace(',','.'))*100);if(!name.trim()||!Number.isSafeInteger(amount)||amount<=0||amount>2147483647||mode==='percent'&&amount>10000)throw Error('Informe o nome e uma comissão válida.');const data=await eventSales('create',{eventId:event.id,name:name.trim(),mode,value:amount});setInvite(location.origin+'/convite-divulgador/'+data.invite);setRows(await eventSales('list',{eventId:event.id}));setName('');setValue('')}catch(err){setError(err.message)}finally{setBusy(false)}}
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
    <label>{mode==='percent'?'Comissão (%)':'Comissão por ingresso (R$)'}<input required type="number" min="0.01" max={mode==='percent'?100:undefined} step="0.01" value={value} onChange={e=>setValue(e.target.value)}/></label>
   </div>
   <p>Percentual calculado sobre o valor dos ingressos após descontos, sem taxa da plataforma. O valor fixo é por unidade vendida. Uma mesa ou camarote corresponde a uma unidade. A comissão é limitada ao valor líquido dos ingressos do pedido.</p>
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
