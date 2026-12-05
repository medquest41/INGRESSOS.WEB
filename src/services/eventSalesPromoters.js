import {supabase,result} from '../lib/supabase'
export async function eventSales(action,payload={}){
 try{return await result(supabase.rpc('event_sales_promoters_api',{action,payload}))}catch(error){if(/PGRST202|does not exist|schema cache|Could not find the function/.test(error.code+' '+error.message))throw Error('Os promotores do evento ainda precisam ser ativados no banco. Solicite ao administrador a atualização 024.');throw error}
}
export async function inviteInfo(secret){try{return await result(supabase.rpc('event_sales_invite_info',{secret}))}catch{throw Error('Não foi possível consultar este convite. Peça ao organizador para conferir se ele está ativo.')}}
export async function eventSalesNetwork(action,payload={}){
 return await result(supabase.rpc('event_sales_network_api',{action,payload}))
}

export async function eventSalesNetworkInfo(token){
 if(!referralPattern.test(token))return null
 return await result(supabase.rpc('event_sales_network_info',{token}))
}

export async function eventSalesTicketPermissions(action,payload){
 return await result(supabase.rpc('event_sales_ticket_permissions_api',{action,payload}))
}

export async function eventSalesMonthlyConfig(action,payload){
 return await result(supabase.rpc('event_sales_monthly_config',{action,payload}))
}

export async function eventSalesMonthlyReport(action,payload){
 return await result(supabase.rpc('event_sales_monthly_report',{action,payload}))
}

export async function eventSalesNextEventGoals(action,payload){
 return await result(supabase.rpc('event_sales_next_event_goals_api',{action,payload}))
}

export async function eventSalesRestrictedTickets(eventId,token){
 const response=await supabase.rpc('event_sales_restricted_tickets',{target_event:eventId,token})
 // During deployment the previous database still has no ticket restrictions.
 if(response.error?.code==='PGRST202')return {available:true,blocked_ticket_ids:[]}
 if(response.error)throw Error(response.error.message)
 if(typeof response.data?.available!=='boolean'||!Array.isArray(response.data.blocked_ticket_ids)){
  throw Error('Resposta inválida ao consultar os ingressos do promotor.')
 }
 return response.data
}

export function eventSalesNetworkLink(token){
 return referralPattern.test(token)?new URL('/indicacao-promotor/'+token,window.location.origin).href:''
}

const referralPattern=/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i
export function getEventSalesReferral(searchParams){
 const secret=searchParams.get('ep')||''
 return referralPattern.test(secret)?secret:''
}
export function isEventSalesLanding(hash,searchParams){
 return hash==='#ingressos'&&Boolean(getEventSalesReferral(searchParams))
}
export function eventSalesLink(slugOrId,referralSecret){
 if(!slugOrId||!referralPattern.test(referralSecret))return ''
 const url=new URL(`/evento/${encodeURIComponent(slugOrId)}`,window.location.origin)
 url.searchParams.set('ep',referralSecret)
 url.hash='ingressos'
 return url.href
}
export const eventSalesMoney=cents=>(Number(cents||0)/100).toLocaleString('pt-BR',{style:'currency',currency:'BRL'})
export const commissionLabel=row=>row.commission_mode==='percent'?(row.commission_value/100).toLocaleString('pt-BR')+(row.commission_tiers?.length?'% de comissão inicial sobre ingressos, sem taxa da plataforma':'% sobre ingressos, sem taxa da plataforma'):eventSalesMoney(row.commission_value)+' por ingresso'
