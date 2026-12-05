import {useEffect,useRef,useState} from 'react'
import {eventSalesNextEventGoals} from '../services/eventSalesPromoters'
import {validateEventSalesTiers} from '../utils/eventSalesTiers'
import CommissionTierClipboard from './CommissionTierClipboard'

function toDraft(goals){
 return goals.map(({units,bonusBps,levelName})=>({
  id:crypto.randomUUID(),
  units:String(units),
  rate:(bonusBps/100).toLocaleString('pt-BR'),
  label:levelName||'',
 }))
}

function goalsFromDraft(draft){
 const tiers=validateEventSalesTiers(draft,0)
 return tiers.map(({units,rateBps},index)=>{
  const levelName=draft[index].label?.trim()
  if(rateBps>2500)throw Error('O acréscimo deve ser de até 25 pontos percentuais.')
  if(levelName?.length>60)throw Error('Use até 60 caracteres no nome do nível.')
  return {units,bonusBps:rateBps,...(levelName?{levelName}:{})}
 })
}

export default function EventSalesNextEventGoals({eventId}){
 const [opened,setOpened]=useState(false)
 const [revision,setRevision]=useState(0)
 const [draft,setDraft]=useState(null)
 const [error,setError]=useState('')
 const [success,setSuccess]=useState('')
 const [saving,setSaving]=useState(false)
 const pending=useRef(false)

 useEffect(()=>{
  if(!opened)return
  let active=true
  eventSalesNextEventGoals('get',{eventId}).then(({goals})=>{
   if(active)setDraft(toDraft(goals))
  }).catch(err=>{if(active)setError(err.message||'Não foi possível carregar as metas.')})
  return()=>{active=false}
 },[opened,eventId,revision])

 function changeDraft(update){
  setDraft(update)
  setError('')
  setSuccess('')
 }

 function addGoal(){
  const goal={id:crypto.randomUUID(),units:'',rate:'',label:''}
  changeDraft(current=>[...current,goal])
 }

 function editGoal(id,field,value){
  changeDraft(current=>current.map(goal=>goal.id===id?{...goal,[field]:value}:goal))
 }

 async function submit(e){
  e.preventDefault()
  if(pending.current)return
  pending.current=true
  setSaving(true)
  setError('')
  setSuccess('')
  try{
   const saved=await eventSalesNextEventGoals('save',{eventId,goals:goalsFromDraft(draft)})
   setDraft(toDraft(saved.goals))
   setSuccess('Metas para próximos eventos salvas.')
  }catch(err){setError(err.message||'Não foi possível salvar as metas.')}
  finally{pending.current=false;setSaving(false)}
 }

 return <details className="event-sales-monthly-panel" onToggle={e=>{if(e.currentTarget.open)setOpened(true)}}>
  <summary>Metas de bônus para os próximos eventos</summary>
  <p>A maior meta atingida em um único evento soma pontos percentuais às faixas de vendas próprias só no próximo evento do mesmo organizador, com comissão de até 25%.</p>
  <p>Por exemplo, com 15 ingressos vendidos em um evento e bônus de +2 p.p., as faixas de 10% e 15% passam a 12% e 17%.</p>
  {opened&&(draft===null?
   error?<><p className="auth-error" role="alert">{error}</p><button type="button" className="ghost-btn" onClick={()=>{setError('');setRevision(current=>current+1)}}>Tentar novamente</button></>:<p role="status">Carregando metas…</p>:
   <form className="event-sales-monthly-form" onSubmit={submit} noValidate>
    {!draft.length&&<p>Nenhuma meta cadastrada.</p>}
    {draft.map((goal,index)=><div className="event-sales-monthly-level" role="group" aria-label={`Meta ${index+1}`} key={goal.id}>
     <div className="event-sales-monthly-fields">
      <label>Nome do nível (opcional)<input maxLength={60} value={goal.label} disabled={saving} onChange={e=>editGoal(goal.id,'label',e.target.value)}/></label>
      <label>Ingressos vendidos em um evento<input inputMode="numeric" required value={goal.units} disabled={saving} onChange={e=>editGoal(goal.id,'units',e.target.value)}/></label>
      <label>Bônus na comissão própria (p.p.)<input inputMode="decimal" required value={goal.rate} disabled={saving} onChange={e=>editGoal(goal.id,'rate',e.target.value)}/></label>
      <button type="button" className="ghost-btn" disabled={saving} onClick={()=>changeDraft(current=>current.filter(row=>row.id!==goal.id))} aria-label={`Remover meta ${index+1}`}>Remover</button>
     </div>
    </div>)}
    <CommissionTierClipboard rows={draft} validate={goalsFromDraft} mode="goals" disabled={saving}
      onApply={rows=>changeDraft(()=>rows.map(row=>({id:crypto.randomUUID(),label:'',...row})))}/>
    {error&&<p className="auth-error" role="alert">{error}</p>}
    {success&&<p role="status">{success}</p>}
    <div className="event-sales-tier-actions">
     <button type="button" className="ghost-btn" disabled={saving} onClick={addGoal}>Adicionar meta</button>
     <button className="primary-small" disabled={saving}>{saving?'Salvando…':'Salvar metas'}</button>
    </div>
   </form>)}
 </details>
}
