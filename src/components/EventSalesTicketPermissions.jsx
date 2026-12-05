import {useEffect,useRef,useState} from 'react'
import {eventSalesTicketPermissions} from '../services/eventSalesPromoters'
import {getReservedCategories,unitKind} from '../utils/reservedUnits'
import {requiredUnitCategory} from '../utils/unitSelection'
import './EventSalesTicketPermissions.css'

const ruleName=allowed=>allowed?'Permitido':'Bloqueado'
const choiceFor=allowed=>allowed===undefined?'inherit':allowed?'allow':'block'
const ruleKey=(promoterId,ticketId)=>promoterId+':'+ticketId
const categoryApply='category'

function ticketCategory(event,ticket,categories){
 const selector=requiredUnitCategory(event,ticket)
 if(selector)return {id:'reserved:'+selector.id,name:selector.name}
 if(ticket.type==='table')return {id:'reserved:table',name:categories.get('table')||'Mesas VIP'}
 if(ticket.type==='camarote'){
  const id=unitKind(ticket)
  return {id:'reserved:'+id,name:categories.get(id)}
 }
 return {id:'individual',name:'Individuais'}
}

export default function EventSalesTicketPermissions({event,promoters}){
 const [opened,setOpened]=useState(false)
 const [retry,setRetry]=useState(0)
 const [rules,setRules]=useState(null)
 const [loadError,setLoadError]=useState('')
 const [feedback,setFeedback]=useState(null)
 const [drafts,setDrafts]=useState({})
 const [promoterId,setPromoterId]=useState('')
 const [category,setCategory]=useState('')
 const [categoryDraft,setCategoryDraft]=useState('')
 const [saving,setSaving]=useState('')
 const requestPending=useRef(false)
 const selected=promoters.find(promoter=>promoter.id===promoterId)
 const scope=selected?.id||''
 const tickets=event.ticketTypes||[]
 const reserved=new Map(getReservedCategories(event).map(item=>[item.id,item.name]))
 const categorized=tickets.map(ticket=>({ticket,category:ticketCategory(event,ticket,reserved)}))
 const categories=new Map(categorized.map(item=>[item.category.id,item.category.name]))
 const activeCategory=categories.has(category)?category:''
 const visibleTickets=categorized.filter(item=>!activeCategory||item.category.id===activeCategory).map(item=>item.ticket)

 useEffect(()=>{
  if(!opened||!tickets.length)return
  let active=true
  eventSalesTicketPermissions('list',{eventId:event.id}).then(data=>{
   if(!active)return
   setRules({
    event:Object.fromEntries(data.event_rules.map(rule=>[rule.ticket_id,rule.allowed])),
    promoter:Object.fromEntries(data.promoter_rules.map(rule=>[ruleKey(rule.promoter_id,rule.ticket_id),rule.allowed])),
   })
  }).catch(error=>{if(active)setLoadError(error.message||'Não foi possível carregar as permissões.')})
  return()=>{active=false}
 },[opened,event.id,tickets.length,retry])

 function changeDraft(key,value){
  setDrafts(current=>({...current,[key]:value}))
  setFeedback(null)
 }

 async function save(eventSubmit,targets,choice,key){
  eventSubmit.preventDefault()
  if(requestPending.current||!targets.length||!choice)return
  requestPending.current=true
  setSaving(key)
  setFeedback(null)
  const allowed=choice==='inherit'?null:choice==='allow'
  const ids=targets.map(ticket=>ticket.id)
  const categoryUpdate=key===categoryApply
  const payload={eventId:event.id,allowed,...(categoryUpdate?{ticketIds:ids}:{ticketId:ids[0]})}
  try{
   const action=scope?'set_promoter_rule':'set_event_rule'
   await eventSalesTicketPermissions(action,scope?{...payload,promoterId:scope}:payload)
   setRules(current=>{
    const group=scope?'promoter':'event'
    const next={...current[group]}
    for(const id of ids){
     const updatedKey=scope?ruleKey(scope,id):id
     if(allowed===null)delete next[updatedKey]
     else next[updatedKey]=allowed
    }
    return {...current,[group]:next}
   })
   setDrafts(current=>{
    const next={...current}
    for(const id of ids)delete next[ruleKey(scope,id)]
    return next
   })
   if(categoryUpdate)setCategoryDraft('')
   setFeedback({key,message:categoryUpdate?'Permissões da categoria salvas.':'Permissão salva.'})
  }catch(error){
   setFeedback({key,message:error.message||'Não foi possível salvar. Tente novamente.',error:true})
  }finally{
   requestPending.current=false
   setSaving('')
  }
 }

 return <details className="event-sales-permissions" onToggle={e=>{if(e.target.open)setOpened(true)}}>
  <summary>Permissões de venda por ingresso</summary>
  <p>Defina quais ingressos cada promotor pode vender pelo seu link. A venda direta na página do evento continua seguindo a disponibilidade do ingresso.</p>
  {!tickets.length?<p>Cadastre os ingressos do evento para configurar as permissões.</p>:
   loadError?<div><p className="auth-error" role="alert">{loadError}</p><button type="button" className="ghost-btn" onClick={()=>{setLoadError('');setRetry(current=>current+1)}}>Tentar novamente</button></div>:
   !rules?<p role="status">Carregando permissões…</p>:
   <>
    <div className="event-sales-permissions-filters">
     <label>Configurar permissões para
      <select value={scope} disabled={Boolean(saving)} onChange={e=>{setPromoterId(e.target.value);setCategoryDraft('');setFeedback(null)}}>
       <option value="">Todos os promotores · Regra do evento</option>
       {promoters.map(promoter=><option value={promoter.id} key={promoter.id}>{promoter.invited_name}</option>)}
      </select>
     </label>
     <label>Categoria de ingresso
      <select value={activeCategory} disabled={Boolean(saving)} onChange={e=>{setCategory(e.target.value);setCategoryDraft('');setFeedback(null)}}>
       <option value="">Todos os ingressos</option>
       {[...categories].map(([id,name])=><option key={id} value={id}>{name}</option>)}
      </select>
     </label>
    </div>
    <p>{selected?'Uma permissão individual prevalece sobre a regra do evento. Selecione “Usar regra do evento” para remover a exceção.':'A regra do evento se aplica a todos os promotores sem uma permissão individual.'}</p>
    {activeCategory&&<form className="event-sales-permissions-bulk" onSubmit={e=>void save(e,visibleTickets,categoryDraft,categoryApply)}>
     <label>Permissão para a categoria
      <select value={categoryDraft} disabled={Boolean(saving)} onChange={e=>{setCategoryDraft(e.target.value);setFeedback(null)}}>
       <option value="">Escolha uma permissão</option>
       {scope&&<option value="inherit">Usar regra do evento</option>}
       <option value="allow">Permitir</option>
       <option value="block">Bloquear</option>
      </select>
     </label>
     <button className="ghost-btn" disabled={!categoryDraft||Boolean(saving)}>{saving===categoryApply?'Salvando…':`Aplicar a ${visibleTickets.length} ${visibleTickets.length===1?'ingresso':'ingressos'}`}</button>
     {feedback?.key===categoryApply&&<p className={feedback.error?'auth-error':undefined} role={feedback.error?'alert':'status'}>{feedback.message}</p>}
    </form>}
    <ul className="event-sales-permissions-list">
     {visibleTickets.map(ticket=>{
      const key=ruleKey(scope,ticket.id)
      const eventAllowed=rules.event[ticket.id]??true
      const override=scope?rules.promoter[key]:undefined
      const current=choiceFor(scope?override:eventAllowed)
      const choice=drafts[key]??current
      const effective=override??eventAllowed
      const details=[ticket.sector,ticket.batch,ticket.unitNumber?'Nº '+ticket.unitNumber:null].filter(Boolean).join(' · ')
      return <li key={ticket.id}>
       <form className="event-sales-permissions-row" onSubmit={e=>{if(choice!==current)void save(e,[ticket],choice,key);else e.preventDefault()}}>
        <div>
         <strong>{ticket.name}</strong>
         {details&&<span>{details}</span>}
         <span className={effective?'permission-allowed':'permission-blocked'}>{ruleName(effective)} pelo link{scope&&override===undefined?' · regra do evento':''}</span>
        </div>
        <label>Permissão
         <select aria-label={'Permissão de '+ticket.name+(details?' · '+details:'')} value={choice} disabled={Boolean(saving)} onChange={e=>changeDraft(key,e.target.value)}>
          {scope&&<option value="inherit">Usar regra do evento ({ruleName(eventAllowed).toLowerCase()})</option>}
          <option value="allow">Permitir</option>
          <option value="block">Bloquear</option>
         </select>
        </label>
        {choice!==current&&<button className="primary-small" disabled={Boolean(saving)}>{saving===key?'Salvando…':'Salvar'}</button>}
        {feedback?.key===key&&<p className={feedback.error?'auth-error':undefined} role={feedback.error?'alert':'status'}>{feedback.message}</p>}
       </form>
      </li>
     })}
    </ul>
   </>}
 </details>
}
