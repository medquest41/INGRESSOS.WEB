import {useEffect,useRef,useState} from 'react'
import {eventSalesMoney,eventSalesMonthlyConfig,eventSalesMonthlyReport} from '../services/eventSalesPromoters'
import {parseEventSalesPercent} from '../utils/eventSalesTiers'
import CommissionTierClipboard from './CommissionTierClipboard'
import EventSalesNextEventGoals from './EventSalesNextEventGoals'
import './EventSalesMonthlyAdmin.css'

const groups=[
 {key:'own',label:'Vendas próprias',limit:2500,example:'0; 10%\n30; 15%'},
 {key:'first',label:'Equipe · 1º nível',limit:500,example:'0; 0%\n7; 1%'},
 {key:'second',label:'Equipe · 2º nível',limit:500,example:'0; 0%\n10; 1%'},
]
const timeZone='America/Sao_Paulo'
const periodFormat=new Intl.DateTimeFormat('pt-BR',{month:'long',year:'numeric',timeZone:'UTC'})
const dateTime=new Intl.DateTimeFormat('pt-BR',{dateStyle:'short',timeStyle:'short',timeZone})
const percentText=bps=>(bps/100).toLocaleString('pt-BR')
const periodText=month=>periodFormat.format(new Date(month.slice(0,7)+'-01T12:00:00Z'))

function currentMonth(){
 const parts=new Intl.DateTimeFormat('pt-BR',{year:'numeric',month:'2-digit',timeZone}).formatToParts()
 return parts.find(part=>part.type==='year').value+'-'+parts.find(part=>part.type==='month').value
}

function ReferralDirectory({registered}){
 const people=new Map(registered.map(row=>[row.id,row]))
 const children=new Map()
 for(const row of registered){
  const parent=people.has(row.parent_id)?row.parent_id:null
  const group=children.get(parent)||[]
  group.push(row)
  children.set(parent,group)
 }
 const stack=(children.get(null)||[]).map(row=>({row,depth:0})).reverse()
 const branches=[]
 const visited=new Set()
 while(stack.length){
  const entry=stack.pop()
  if(visited.has(entry.row.id))continue
  visited.add(entry.row.id)
  branches.push(entry)
  for(const row of (children.get(entry.row.id)||[]).slice().reverse())stack.push({row,depth:entry.depth+1})
 }
 return <details className="event-sales-monthly-directory">
  <summary>Árvore de indicações · {registered.length} promotores</summary>
  <ul>{branches.map(({row,depth})=><li key={row.id} style={{'--referral-depth':Math.min(6,depth)}}>
   <strong>{row.name}</strong>
   {people.has(row.parent_id)&&<small>Indicação de {people.get(row.parent_id).name}</small>}
  </li>)}</ul>
 </details>
}

function initialDraft(terms){
 const draft=Object.fromEntries(groups.map(({key})=>[key,terms[key].map((row,index)=>({
  id:index,units:String(row.units),rate:percentText(row.rateBps),
 }))]))
 return {...draft,rewards:terms.rewards.map((reward,index)=>({id:index,units:String(reward.units),title:reward.title}))}
}

function positiveUnits(value){
 const units=Number(value)
 if(!/^\d+$/.test(value)||!Number.isSafeInteger(units)||units<1||units>2147483647)throw Error('Use uma quantidade inteira e positiva de ingressos.')
 return units
}

function monthlyTierRows(rows,label,limit){
 if(!rows.length||rows[0].units.trim()!=='0')throw Error('A lista precisa começar com a faixa inicial de 0 ingressos.')
 if(rows.length>limit+1)throw Error('A lista excede a quantidade de faixas permitida.')
 let lastUnits=-1
 let lastRate=-1
 return rows.map((row,index)=>{
  const units=index===0?0:positiveUnits(row.units)
  const rateBps=/^0(?:[.,]0{1,2})?$/.test(row.rate.trim())?0:parseEventSalesPercent(row.rate)
  if(rateBps>limit||rateBps<=lastRate||units<=lastUnits)throw Error(`Confira as faixas crescentes de ${label.toLowerCase()} e o limite de ${percentText(limit)}%.`)
  lastUnits=units
  lastRate=rateBps
  return {units,rateBps}
 })
}

function withInitialTier(rows,initialTier){
 return rows[0]?.units.trim()==='0'?rows:[initialTier,...rows]
}

function termsFromDraft(draft){
 const terms=Object.fromEntries(groups.map(({key,label,limit})=>[key,monthlyTierRows(draft[key],label,limit)]))
 let lastReward=0
 terms.rewards=draft.rewards.map(row=>{
  const units=positiveUnits(row.units)
  if(units<=lastReward)throw Error('Informe as metas dos prêmios em ordem crescente.')
  lastReward=units
  const title=row.title.trim()
  if(!title||title.length>120)throw Error('Informe um nome de prêmio com até 120 caracteres.')
  return {units,title}
 })
 return terms
}

function MonthlyTermsForm({initial,onSave}){
 const [draft,setDraft]=useState(()=>initialDraft(initial))
 const [saving,setSaving]=useState(false)
 const [error,setError]=useState('')
 const pending=useRef(false)
 function edit(group,id,field,value){setDraft(current=>({...current,[group]:current[group].map(row=>row.id===id?{...row,[field]:value}:row)}))}
 function remove(group,id){setDraft(current=>({...current,[group]:current[group].filter(row=>row.id!==id)}))}
 function add(group,field){
  const row={id:crypto.randomUUID(),units:'',[field]:''}
  setDraft(current=>({...current,[group]:[...current[group],row]}))
 }
 function replaceTiers(group,rows){
  setDraft(current=>({...current,[group]:withInitialTier(rows,current[group][0]).map(({units,rate},index)=>({id:index,units,rate}))}))
  setError('')
 }
 async function submit(e){
  e.preventDefault()
  if(pending.current)return
  setError('')
  pending.current=true
  setSaving(true)
  try{await onSave(termsFromDraft(draft))}
  catch(err){setError(err.message)}
  finally{pending.current=false;setSaving(false)}
 }
 return <form className="event-sales-monthly-form" onSubmit={submit} noValidate>
  {groups.map(({key,label,limit,example})=><details className="event-sales-monthly-level" key={key} open={key==='own'}>
   <summary>{label} · Limite {percentText(limit)}%</summary>
   <div>
    {draft[key].map((row,index)=><div className="event-sales-monthly-edit-row" key={row.id}>
     {index>0&&<label>A partir de (ingressos)<input required inputMode="numeric" value={row.units} disabled={saving} onChange={e=>edit(key,row.id,'units',e.target.value)}/></label>}
     <label>{index===0?'Comissão ou bônus inicial (%)':'Percentual da faixa (%)'}<input required inputMode="decimal" value={row.rate} disabled={saving} onChange={e=>edit(key,row.id,'rate',e.target.value)}/></label>
     {index>0&&<button type="button" className="ghost-btn" disabled={saving} onClick={()=>remove(key,row.id)} aria-label={`Remover faixa ${index+1} de ${label.toLowerCase()}`}>Remover</button>}
    </div>)}
    <button type="button" className="ghost-btn" disabled={saving||draft[key].length>=limit+1} onClick={()=>add(key,'rate')}>Adicionar faixa</button>
    <CommissionTierClipboard rows={draft[key]} onApply={rows=>replaceTiers(key,rows)}
     validate={rows=>monthlyTierRows(withInitialTier(rows,draft[key][0]),label,limit)} example={example} disabled={saving}/>
   </div>
  </details>)}
  <details className="event-sales-monthly-level">
   <summary>Prêmios por meta de vendas</summary>
   <div>
    {draft.rewards.map((reward,index)=><div className="event-sales-monthly-edit-row" key={reward.id}>
     <label>Meta (ingressos)<input required inputMode="numeric" value={reward.units} disabled={saving} onChange={e=>edit('rewards',reward.id,'units',e.target.value)}/></label>
     <label>Nome do prêmio<input required maxLength={120} value={reward.title} disabled={saving} onChange={e=>edit('rewards',reward.id,'title',e.target.value)}/></label>
     <button type="button" className="ghost-btn" disabled={saving} onClick={()=>remove('rewards',reward.id)} aria-label={`Remover prêmio ${index+1}`}>Remover</button>
    </div>)}
    <button type="button" className="ghost-btn" disabled={saving||draft.rewards.length>=32} onClick={()=>add('rewards','title')}>Adicionar prêmio</button>
   </div>
  </details>
  {error&&<p className="auth-error" role="alert">{error}</p>}
  <button className="primary-small" disabled={saving}>{saving?'Salvando…':'Salvar regras mensais'}</button>
 </form>
}

function MonthlyConfig({eventId}){
 const [data,setData]=useState(null)
 const [notice,setNotice]=useState('')
 const [error,setError]=useState('')
 const [revision,setRevision]=useState(0)
 useEffect(()=>{
  let active=true
  eventSalesMonthlyConfig('get',{eventId}).then(next=>{if(active)setData(next)}).catch(err=>{if(active)setError(err.message)})
  return()=>{active=false}
 },[eventId,revision])
 async function save(terms){
  await eventSalesMonthlyConfig('save',{eventId,terms})
  setNotice('Regras mensais salvas.')
  setData(null)
  setError('')
  setRevision(current=>current+1)
 }
 const initial=data?.future||data?.current
 return <>
  <p>A faixa atingida recalcula as vendas elegíveis de todo o mês. As vendas da equipe contam por nível.</p>
  <p>Promotores aderem após aceitar as condições. Alterações passam a valer no mês seguinte.</p>
  {notice&&<p role="status">{notice}</p>}
  {error?<><p className="auth-error" role="alert">{error}</p><button type="button" className="ghost-btn" onClick={()=>{setError('');setRevision(current=>current+1)}}>Tentar novamente</button></>:
   !data?<p role="status">Carregando regras…</p>:
   <>
    <p>{data.current?'Modelo mensal ativo.':'Salve as regras para oferecer comissões mensais aos promotores.'}</p>
    {data.future?.effective_month&&<p>Próximas regras entram em vigor em <strong>{periodText(data.future.effective_month)}</strong>.</p>}
    <MonthlyTermsForm key={initial?.id||'defaults'} initial={initial?.terms||data.defaultTerms} onSave={save}/>
   </>}
 </>
}

function ReceiptForm({eventId,report,onSaved,onBusy}){
 const eligible=report.rows.filter(row=>Number(row.available_cents)>0)
 const [promoterId,setPromoterId]=useState('')
 const [amount,setAmount]=useState('')
 const [reference,setReference]=useState('')
 const [confirmed,setConfirmed]=useState(false)
 const [error,setError]=useState('')
 const [saving,setSaving]=useState(false)
 const request=useRef(null)
 const pending=useRef(false)
 const target=eligible.find(row=>row.payee_id===promoterId)
 if(!report.closed||!eligible.length)return null

 async function submit(e){
  e.preventDefault()
  if(pending.current||!confirmed||!target)return
  setError('')
  const normalized=amount.trim().replace(',','.')
  const [whole,fraction='']=normalized.split('.')
  const amountCents=Number(whole)*100+Number(fraction.padEnd(2,'0'))
  if(!/^\d+(?:\.\d{1,2})?$/.test(normalized)||!Number.isSafeInteger(amountCents)||amountCents<=0||amountCents>Number(target.available_cents)){
   setError('Informe um valor positivo de até '+eventSalesMoney(target.available_cents)+'.')
   return
  }
  const receipt=reference.trim()
  if(receipt.length<3||receipt.length>120){setError('Informe a referência do comprovante com 3 a 120 caracteres.');return}
  const payload={eventId,month:report.month.slice(0,7),promoterId:target.payee_id,amountCents,reference:receipt}
  const key=JSON.stringify(payload)
  if(request.current?.key!==key)request.current={key,id:crypto.randomUUID()}
  pending.current=true
  setSaving(true)
  onBusy(true)
  try{
   await eventSalesMonthlyReport('record_payment',{...payload,requestId:request.current.id})
   request.current=null
   setAmount('');setReference('');setConfirmed(false)
   onSaved()
  }catch(err){setError(err.message)}
  finally{pending.current=false;setSaving(false);onBusy(false)}
 }
 return <form className="event-sales-monthly-receipt" onSubmit={submit}>
  <h4>Registrar pagamento já realizado</h4>
  <div className="event-sales-monthly-fields">
   <label>Promotor que recebeu<select required value={target?.payee_id||''} disabled={saving} onChange={e=>setPromoterId(e.target.value)}>
    <option value="">Escolha o promotor</option>
    {eligible.map(row=><option key={row.payee_id} value={row.payee_id}>{row.name} · {eventSalesMoney(row.available_cents)} a pagar</option>)}
   </select></label>
   <label>Valor pago (R$)<input required inputMode="decimal" maxLength={16} value={amount} disabled={saving} onChange={e=>setAmount(e.target.value)}/></label>
   <label>Referência do comprovante<input required minLength={3} maxLength={120} value={reference} disabled={saving} onChange={e=>setReference(e.target.value)}/></label>
  </div>
  <label className="event-sales-monthly-check"><input type="checkbox" required checked={confirmed} disabled={saving} onChange={e=>setConfirmed(e.target.checked)}/>Conferi a transferência já realizada e o comprovante.</label>
  {error&&<p className="auth-error" role="alert">{error}</p>}
  <button className="primary-small" disabled={saving||!confirmed||!target}>{saving?'Registrando…':'Registrar comprovante'}</button>
 </form>
}

function MonthlyReport({eventId}){
 const [filters,setFilters]=useState(()=>({month:currentMonth(),promoterId:'',level:''}))
 const [query,setQuery]=useState(filters)
 const [report,setReport]=useState(null)
 const [registered,setRegistered]=useState([])
 const [error,setError]=useState('')
 const [notice,setNotice]=useState('')
 const [recording,setRecording]=useState(false)
 const [revision,setRevision]=useState(0)
 useEffect(()=>{
  let active=true
  const payload={eventId,month:query.month}
  if(query.promoterId)payload.promoterId=query.promoterId
  if(query.level!=='')payload.level=Number(query.level)
  eventSalesMonthlyReport('report',payload).then(data=>{
   if(!active)return
   setReport(data)
   setRegistered(data.registered)
  }).catch(err=>{if(active)setError(err.message)})
  return()=>{active=false}
 },[eventId,query,revision])
 function refresh(){
  setReport(null);setError('')
  setRevision(current=>current+1)
 }
 function consult(e){
  e.preventDefault()
  if(recording)return
  setQuery({...filters})
  setReport(null);setError('');setNotice('')
 }
 const change=(field,value)=>setFilters(current=>({...current,[field]:value}))
 const columns=[['tickets','Ingressos próprios vendidos'],['own_cents','Comissão própria'],['first_cents','Bônus · 1º nível'],['second_cents','Bônus · 2º nível'],['total_cents','Comissão total'],['pending_cents','Aguardando fechamento'],['available_cents','A pagar'],['paid_cents','Pago']]
 return <>
  <form className="event-sales-monthly-filters" onSubmit={consult}>
   <label>Mês<input required disabled={recording} type="month" pattern="[0-9]{4}-(0[1-9]|1[0-2])" value={filters.month} onChange={e=>change('month',e.target.value)}/></label>
   <label>Promotor<select aria-label="Filtrar por promotor" disabled={recording} value={filters.promoterId} onChange={e=>change('promoterId',e.target.value)}>
    <option value="">Todos os promotores</option>
    {registered.map(row=><option key={row.id} value={row.id}>{row.name}</option>)}
   </select></label>
   <label>Promotores com comissão em<select disabled={recording} value={filters.level} onChange={e=>change('level',e.target.value)}>
    <option value="">Todas</option><option value="0">Vendas próprias</option><option value="1">Equipe · 1º nível</option><option value="2">Equipe · 2º nível</option>
   </select></label>
   <button className="ghost-btn" disabled={recording}>Consultar relatório</button>
  </form>
  {notice&&<p role="status">{notice}</p>}
  {error?<><p className="auth-error" role="alert">{error}</p><button type="button" className="ghost-btn" onClick={refresh}>Tentar novamente</button></>:
   !report?<p role="status">Carregando relatório mensal…</p>:
   <>
    <h4>Totais do evento · {periodText(report.month)} · {report.closed?'Fechado':'Em apuração'}</h4>
    <dl className="event-sales-monthly-totals">
     {[['gross_total_cents','Faturamento bruto confirmado'],['net_ticket_cents','Valor líquido dos ingressos'],['commission_cents','Comissões mensais apuradas'],['revenue_cents','Receita após comissões mensais']].map(([key,label])=><div key={key}><dt>{label}</dt><dd>{eventSalesMoney(report[key])}</dd></div>)}
    </dl>
    {registered.length>0&&<ReferralDirectory registered={registered}/>}
    {report.rows.length?<div className="event-sales-monthly-scroll" role="region" aria-label="Apuração mensal por promotor" tabIndex={0}>
     <table><thead><tr><th scope="col">Promotor</th>{columns.map(([key,label])=><th scope="col" key={key}>{label}</th>)}</tr></thead>
      <tbody>{report.rows.map(row=><tr key={row.payee_id}><th scope="row">{row.name}</th>{columns.map(([key])=><td key={key}>{key==='tickets'?Number(row[key]).toLocaleString('pt-BR'):eventSalesMoney(row[key])}</td>)}</tr>)}</tbody>
     </table>
    </div>:<p>Nenhuma comissão encontrada para estes filtros.</p>}
    {report.rewards.length>0&&<div><h4>Prêmios alcançados</h4><ul>{report.rewards.map((row,index)=><li key={row.payee_id+':'+index}>{row.name} · {row.title} · Meta de {row.units} ingressos</li>)}</ul></div>}
    <ReceiptForm key={report.month} eventId={eventId} report={report} onBusy={setRecording} onSaved={()=>{setNotice('Comprovante registrado.');refresh()}}/>
    <h4>Pagamentos registrados</h4>
    {report.history.length?<ul className="event-sales-monthly-history">{report.history.map(row=><li key={row.id}>
     <strong>{row.name} · {eventSalesMoney(row.amount_cents)}</strong>
     <span>{dateTime.format(new Date(row.recorded_at))} · Comprovante {row.reference}</span>
    </li>)}</ul>:<p>Nenhum comprovante registrado para este período.</p>}
   </>}
 </>
}

export default function EventSalesMonthlyAdmin({eventId}){
 const [policy,setPolicy]=useState(false)
 const [report,setReport]=useState(false)
 return <div className="event-sales-monthly">
  <details className="event-sales-monthly-panel" onToggle={e=>{if(e.currentTarget.open)setPolicy(true)}}>
   <summary>Regras da comissão mensal</summary>
   {policy&&<MonthlyConfig eventId={eventId}/>}
  </details>
  <EventSalesNextEventGoals eventId={eventId}/>
  <details className="event-sales-monthly-panel" onToggle={e=>{if(e.currentTarget.open)setReport(true)}}>
   <summary>Relatório mensal de comissões</summary>
   {report&&<MonthlyReport eventId={eventId}/>}
  </details>
 </div>
}
