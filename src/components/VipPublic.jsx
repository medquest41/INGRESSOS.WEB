import {useState} from 'react'
import {Link,useSearchParams} from 'react-router-dom'
import {useAuth} from '../store/AuthStore'
import {getEventSalesReferral} from '../services/eventSalesPromoters'
import {joinVip} from '../services/vip'
import {needsAgeConfirmation} from '../utils/experience'

function paidVipCheckoutPath(event,list,eventSalesReferral){
 const params=new URLSearchParams({event:event.id,ticket:list.ticketTypeId,q:'1',vip:list.id})
 if(eventSalesReferral)params.set('ep',eventSalesReferral)
 return `/checkout?${params}`
}
export default function VipPublic({event,onPaidSelection}){
 const [searchParams]=useSearchParams()
 const eventSalesReferral=getEventSalesReferral(searchParams)
 const {currentUser,startGuest}=useAuth(),[selected,setSelected]=useState(null),[person,setPerson]=useState({name:'',cpf:'',phone:'',birthDate:'',ageConfirmed:false}),[message,setMessage]=useState(''),[busy,setBusy]=useState(false),[now]=useState(()=>Date.now());const lists=(event.vipLists||[]).filter(l=>l.active!==false&&l.visible!==false&&(!l.deadline||new Date(l.deadline).getTime()>now));return lists.length>0&&<section className="vip16"><h2>Lista VIP ✨</h2>{lists.map(l=><article key={l.id}><h3>{l.name}</h3><p>{l.condition} • {l.audience==='personalizado'?l.customAudience:l.audience}</p><p>{l.rules}{l.deadline&&' • Até '+new Date(l.deadline).toLocaleString('pt-BR')}</p><p>{Number(l.price)>0?'R$ '+Number(l.price).toFixed(2):'Grátis'}</p>{Number(l.price)>0?<Link className="primary-small" onClick={()=>onPaidSelection?.(l.ticketTypeId)} to={paidVipCheckoutPath(event,l,eventSalesReferral)}>Participar e pagar</Link>:<button className="primary-small" onClick={()=>{setSelected(l);setMessage('')}}>Participar</button>}</article>)}{selected&&<form onSubmit={async e=>{e.preventDefault();setBusy(true);try{let user=currentUser;if(!user){const response=await startGuest();user=response?.data?.user||response?.user||response}await joinVip(event,selected,person,user);setMessage('Inscrição confirmada na lista VIP. Apresente documento na entrada.');setSelected(null)}catch(err){setMessage(err.message)}finally{setBusy(false)}}}><h3>{selected.name}</h3><div className="form-grid">{[['name','Nome completo','text'],['cpf','CPF','text'],['phone','Telefone','tel'],['birthDate','Data de nascimento','date']].map(([key,label,type])=><label key={key}>{label}<input required type={type} value={person[key]} onChange={e=>setPerson({...person,[key]:e.target.value})}/></label>)}</div>{needsAgeConfirmation(event)&&<label className="check16"><input required type="checkbox" checked={person.ageConfirmed} onChange={e=>setPerson({...person,ageConfirmed:e.target.checked})}/>Confirmo que tenho 18 anos ou mais.</label>}<button disabled={busy} className="primary-small">{busy?'Salvando...':'Confirmar participação'}</button><button type="button" className="ghost-btn" onClick={()=>setSelected(null)}>Fechar</button></form>}<p role="status">{message}</p></section>}
