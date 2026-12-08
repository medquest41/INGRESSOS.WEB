import {readFile} from 'node:fs/promises'
import assert from 'node:assert/strict'
import {pathToFileURL} from 'node:url'
const {PGlite}=await import(process.env.PGLITE_MODULE?pathToFileURL(process.env.PGLITE_MODULE).href:'@electric-sql/pglite')
const db=new PGlite()
await db.exec(`create role anon;create role authenticated;create schema auth;grant usage on schema auth to anon,authenticated;
create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;
create table auth.users(id uuid primary key,email text,email_confirmed_at timestamptz,is_anonymous boolean default false);
create table profiles(id uuid primary key,role text,active boolean,organization_id uuid);
create table organizations(id uuid primary key,active boolean not null default true);
create table events(id uuid primary key,organization_id uuid,title text,slug text,published boolean not null default true,archived boolean default false,details jsonb not null default '{}');
create table ticket_types(id uuid primary key,event_id uuid not null references events(id));
create table orders(id uuid primary key,user_id uuid,event_id uuid references events(id),ticket_type_id uuid references ticket_types(id),source text,status text,quantity integer,subtotal_cents bigint,discount_cents bigint default 0,payment_review boolean default false,created_at timestamptz default now(),total_cents integer,payment_id text,test_archived_at timestamptz);
create table payments(order_id uuid references orders(id),provider text,provider_id text unique,status text,amount_cents integer,currency text);
create table refunds(order_id uuid references orders(id),amount_cents integer,status text);
create table order_status_history(order_id uuid references orders(id),to_status text,created_at timestamptz);`)
await db.exec(await readFile(new URL('../supabase/migrations/024_event_sales_promoters.sql',import.meta.url),'utf8'))
const owner='10000000-0000-4000-8000-000000000001',bruno='10000000-0000-4000-8000-000000000002',buyer='10000000-0000-4000-8000-000000000003',event='20000000-0000-4000-8000-000000000001',other='20000000-0000-4000-8000-000000000002',org='30000000-0000-4000-8000-000000000001'
const platformOwner='10000000-0000-4000-8000-000000000004',otherAdmin='10000000-0000-4000-8000-000000000005'
await db.query(`insert into auth.users(id,email,email_confirmed_at) values ($1,'owner@example.test',now()),($2,'bruno@example.test',now()),($3,'buyer@example.test',now()),($4,'ingressosaltatemporada@gmail.com',now()),($5,'admin@example.test',now())`,[owner,bruno,buyer,platformOwner,otherAdmin])
await db.query(`insert into profiles values ($1,'organizador',true,$6),($2,'cliente',true,null),($3,'cliente',true,null),($4,'admin',true,null),($5,'admin',true,null)`,[owner,bruno,buyer,platformOwner,otherAdmin,org])
await db.query('insert into organizations(id) values($1)',[org])
await db.query(`insert into events(id,organization_id,title,slug) values ($1,$3,'Evento A','evento-a'),($2,$3,'Evento B','evento-b')`,[event,other,org])
async function identity(id,role='authenticated'){await db.exec('reset role');await db.query(`select set_config('request.jwt.claim.sub',$1,false)`,[id]);await db.exec('set role '+role)}
async function rpc(action,payload={}){return (await db.query('select public.event_sales_promoters_api($1,$2::jsonb) as data',[action,JSON.stringify(payload)])).rows[0].data}
await identity(owner)
const invite=await rpc('create',{eventId:event,name:'Bruno',mode:'percent',value:1000})
await identity(buyer);await assert.rejects(()=>rpc('list',{eventId:event}),/permissao/)
await identity(bruno);await assert.rejects(()=>rpc('join',{secret:invite.invite,accepted:false}),/Aceite/)
await rpc('join',{secret:invite.invite,accepted:true});const mine=await rpc('mine');assert.equal(mine.length,1);assert.equal(mine[0].invite_secret,null)
const referral=mine[0].referral_secret;assert.ok(referral)
await identity(buyer);await assert.rejects(()=>rpc('join',{secret:invite.invite,accepted:true}),/outra conta/)
async function sale(id,ev,user,source,status='approved'){await db.exec('reset role');return db.query(`insert into orders(id,event_id,user_id,source,status,quantity,subtotal_cents,discount_cents) values ($1,$2,$3,$4,$5,2,10000,1000)`,[id,ev,user,source,status])}
const o1='40000000-0000-4000-8000-000000000001',o2='40000000-0000-4000-8000-000000000002',o3='40000000-0000-4000-8000-000000000003'
await sale(o1,event,buyer,'event-promoter:'+referral)
await sale(o2,event,bruno,'event-promoter:'+referral)
await assert.rejects(()=>sale(o3,other,buyer,'event-promoter:'+referral),/indisponivel/)
await identity(bruno);let rows=await rpc('mine');assert.equal(rows[0].tickets,2);assert.equal(rows[0].sales_cents,9000);assert.equal(rows[0].commission_cents,900)
await db.exec('reset role');await db.query('update orders set payment_review=true where id=$1',[o1]);await identity(bruno);assert.equal((await rpc('mine'))[0].commission_cents,0)
await db.exec('reset role');await db.query(`update orders set payment_review=false,status='refunded' where id=$1`,[o1]);await identity(bruno);assert.equal((await rpc('mine'))[0].commission_cents,0)
await db.exec('reset role');await db.query(`update orders set status='approved' where id=$1`,[o1]);await identity(owner);await rpc('toggle',{eventId:event,id:invite.id,active:false});await assert.rejects(()=>sale(o3,event,buyer,'event-promoter:'+referral),/indisponivel/)
await identity(bruno);assert.equal((await rpc('mine'))[0].commission_cents,900)
await identity(owner);const fixed=await rpc('create',{eventId:other,name:'Bruno B',mode:'fixed',value:2000});await identity(bruno);await rpc('join',{secret:fixed.invite,accepted:true});const b=(await rpc('mine')).find(r=>r.event_id===other);await sale(o3,other,buyer,'event-promoter:'+b.referral_secret);await identity(bruno);assert.equal((await rpc('mine')).find(r=>r.event_id===other).commission_cents,4000)

await identity(owner)
const separate=await rpc('create',{eventId:other,name:'Outra promotora',mode:'percent',value:500})
const pending=await rpc('create',{eventId:other,name:'Convite pendente',mode:'percent',value:500})
await identity(buyer)
await rpc('join',{secret:separate.invite,accepted:true})
await db.exec('reset role')
for(const [migration,name] of [
 ['017_legal_documents_acceptances.sql','legal_is_owner'],
 ['020_promoter_program.sql','promoter_require_owner'],
 ['020_promoter_program.sql','promoter_event_date']
]){
 const source=await readFile(new URL('../supabase/migrations/'+migration,import.meta.url),'utf8')
 const definition=source.match(new RegExp('create function public\\.'+name+'\\([\\s\\S]*?\\$\\$;'))?.[0]
 assert.ok(definition)
 await db.exec(definition)
}
await db.exec(await readFile(new URL('../supabase/migrations/032_event_sales_promoter_links.sql',import.meta.url),'utf8'))

for(const user of [owner,bruno,buyer,otherAdmin]){
 await identity(user)
 await assert.rejects(()=>rpc('by_promoter',{userId:bruno}),/Administrador Geral/)
}
await identity(platformOwner)
await assert.rejects(()=>rpc('by_promoter'),/Selecione o promotor/)
const history=await rpc('by_promoter',{userId:bruno})
assert.deepEqual(history.map(row=>row.event_id).sort(),[event,other])
assert.ok(history.every(row=>row.invite_secret===null))
const active=history.find(row=>row.event_id===other),inactive=history.find(row=>row.event_id===event)
assert.equal(active.referral_secret,b.referral_secret)
assert.equal(active.registered,true)
assert.equal(active.event_published,true)
assert.equal(active.event_archived,false)
assert.equal(active.commission_cents,4000)
assert.equal(inactive.referral_secret,null)
assert.equal(inactive.commission_cents,900)
assert.equal((await rpc('by_promoter',{userId:buyer})).length,1)
assert.deepEqual(await rpc('by_promoter',{userId:platformOwner}),[])

const unpaidOrder='40000000-0000-4000-8000-000000000004'
await sale(unpaidOrder,other,platformOwner,'event-promoter:'+b.referral_secret,'pending')
for(const status of ['pending','cancelled']){
 await db.exec('reset role')
 await db.query('update orders set status=$2 where id=$1',[unpaidOrder,status])
 await identity(platformOwner)
 const row=(await rpc('by_promoter',{userId:bruno})).find(entry=>entry.event_id===other)
 assert.equal(row.tickets,2)
 assert.equal(row.commission_cents,4000)
 assert.equal(row.orders.find(order=>order.id===unpaidOrder).status,status)
 assert.equal(row.orders.find(order=>order.id===unpaidOrder).commissionCents,0)
}

await identity(owner)
const listed=await rpc('list',{eventId:other})
assert.equal(listed.find(row=>row.id===fixed.id).referral_secret,b.referral_secret)
assert.equal(listed.find(row=>row.id===pending.id).referral_secret,null)
assert.equal(listed.find(row=>row.id===pending.id).invite_secret,pending.invite)
await identity(bruno)
assert.equal((await rpc('mine')).find(row=>row.event_id===other).referral_secret,b.referral_secret)
assert.equal((await rpc('mine')).find(row=>row.event_id===event).referral_secret,null)
assert.equal((await rpc('mine')).some(row=>row.id===separate.id),false)

for(const [published,archived] of [[false,false],[true,true]]){
 await db.exec('reset role')
 await db.query('update events set published=$2,archived=$3 where id=$1',[other,published,archived])
 await identity(platformOwner)
 const row=(await rpc('by_promoter',{userId:bruno})).find(entry=>entry.event_id===other)
 assert.equal(row.referral_secret,null)
 assert.equal(row.event_published,published)
 assert.equal(row.event_archived,archived)
 assert.equal(row.commission_cents,4000)
 await identity(owner)
 assert.equal((await rpc('list',{eventId:other})).find(entry=>entry.id===fixed.id).referral_secret,null)
}

await identity('', 'anon');await assert.rejects(()=>db.query('select * from event_sales_promoters'),/permission denied/);await assert.rejects(()=>rpc('mine'),/permission denied/)
await assert.rejects(()=>rpc('by_promoter',{userId:bruno}),/permission denied/)
assert.ok((await db.query('select event_sales_invite_info($1) as info',[fixed.invite])).rows[0].info)

await db.exec('reset role')
const tierMigration=await readFile(new URL('../supabase/migrations/033_event_sales_commission_tiers.sql',import.meta.url),'utf8')
await db.exec(tierMigration)
await db.exec(tierMigration)
const tierEvent='20000000-0000-4000-8000-000000000003'
await db.query(`insert into events(id,organization_id,title,slug) values($1,$2,'Evento por metas','evento-metas')`,[tierEvent,org])
const terms={mode:'percent',value:1000,tiers:[{units:2,rateBps:1500},{units:5,rateBps:2000}],strategy:'progressive'}
const config={eventId:tierEvent,name:'Bruno metas',mode:terms.mode,value:terms.value,tiers:terms.tiers}
await identity(buyer)
await assert.rejects(()=>rpc('create_tiered',config),/permissao/)
await identity(owner)
for(const invalid of [
 {...config,mode:'fixed'},
 {...config,tiers:[{units:2,rateBps:1000}]},
 {...config,tiers:[{units:5,rateBps:1500},{units:2,rateBps:2000}]},
 {...config,tiers:[{units:2.5,rateBps:1500}]},
 {...config,tiers:[{units:200,rateBps:10001}]},
]) await assert.rejects(()=>rpc('create_tiered',invalid),/comissão|faixas|percentual/)

const tierInvite=await rpc('create_tiered',config)
await identity('','anon')
const tierInfo=(await db.query('select event_sales_invite_info($1) as info',[tierInvite.invite])).rows[0].info
assert.deepEqual(tierInfo.acceptanceTerms,terms)
await assert.rejects(()=>db.query('select public.event_sales_promoters_api_v032($1,$2)', ['mine','{}']),/permission denied/)
await identity(bruno)
await assert.rejects(()=>rpc('join',{secret:tierInvite.invite,accepted:true}),/confira as faixas/)
await assert.rejects(()=>rpc('join',{secret:tierInvite.invite,accepted:true,acceptanceTerms:{...terms,value:500}}),/confira as faixas/)
await rpc('join',{secret:tierInvite.invite,accepted:true,acceptanceTerms:terms})
const tierReferral=(await rpc('mine')).find(row=>row.id===tierInvite.id).referral_secret
const [tierFirst,tierLater,unverified]=[101,102,103].map(n=>'40000000-0000-4000-8000-'+String(n).padStart(12,'0'))

async function tierOrder({id,provider,subtotal,discount,total,createdAt,confirmedAt}) {
 await db.exec('reset role')
 await db.query(`insert into orders(id,event_id,user_id,source,status,quantity,subtotal_cents,discount_cents,total_cents,created_at,payment_id) values($1,$2,$3,$4,'approved',3,$5,$6,$7,$8,$9)`,[id,tierEvent,buyer,'event-promoter:'+tierReferral,subtotal,discount,total,createdAt,provider])
 await db.query(`insert into order_status_history values($1,'approved',$2)`,[id,confirmedAt])
 if(provider)await db.query(`insert into payments values($1,'mercadopago',$2,'approved',$3,'BRL')`,[id,provider,total])
}

await tierOrder({id:tierLater,provider:'202',subtotal:13000,discount:1000,total:13200,createdAt:'2026-11-30T11:00:00Z',confirmedAt:'2026-11-30T11:10:00Z'})
await tierOrder({id:tierFirst,provider:'201',subtotal:10001,discount:500,total:10451,createdAt:'2026-11-30T11:02:00Z',confirmedAt:'2026-11-30T11:04:00Z'})
await tierOrder({id:unverified,provider:null,subtotal:60000,discount:0,total:66000,createdAt:'2026-11-30T10:58:00Z',confirmedAt:'2026-11-30T11:03:00Z'})

await identity(bruno)
let tierRow=(await rpc('mine')).find(row=>row.id===tierInvite.id)
assert.equal(tierRow.tickets,6)
assert.equal(tierRow.sales_cents,21501)
assert.equal(tierRow.commission_cents,3467)
assert.deepEqual(tierRow.commission_tiers,terms.tiers)
assert.equal(tierRow.orders.find(order=>order.id===tierFirst).commissionCents,1267)
assert.equal(tierRow.orders.find(order=>order.id===tierLater).commissionCents,2200)
assert.equal(tierRow.orders.find(order=>order.id===unverified).commissionCents,0)
assert.equal((await rpc('mine')).find(row=>row.id===fixed.id).commission_cents,4000)
await identity(owner)
assert.equal((await rpc('list',{eventId:tierEvent}))[0].commission_cents,3467)
await identity(platformOwner)
assert.equal((await rpc('by_promoter',{userId:bruno})).find(row=>row.id===tierInvite.id).commission_cents,3467)

await db.exec('reset role')
await db.query(`insert into refunds values($1,10451,'approved')`,[tierFirst])
await identity(bruno)
tierRow=(await rpc('mine')).find(row=>row.id===tierInvite.id)
assert.equal(tierRow.tickets,3)
assert.equal(tierRow.commission_cents,1600)
assert.equal(tierRow.orders.find(order=>order.id===tierFirst).commissionCents,0)

const networkEvent='20000000-0000-4000-8000-000000000004'
const [maria,pedro,ana]=[6,7,8].map(n=>'10000000-0000-4000-8000-'+String(n).padStart(12,'0'))
await db.exec('reset role')
await db.query(`insert into events(id,organization_id,title,slug) values($1,$2,'Evento com indicações','evento-rede')`,[networkEvent,org])
for(const [index,user] of [maria,pedro,ana].entries()){
 await db.query(`insert into auth.users(id,email,email_confirmed_at) values($1,$2,now())`,[user,`network-${index}@example.test`])
 await db.query(`insert into profiles values($1,'cliente',true,null)`,[user])
}
await identity(owner)
const oldInvite=await rpc('create',{eventId:networkEvent,name:'João',mode:'percent',value:1000})
await identity(bruno)
await rpc('join',{secret:oldInvite.invite,accepted:true})

await db.exec('reset role')
const networkMigration=await readFile(new URL('../supabase/migrations/034_event_sales_promoter_network.sql',import.meta.url),'utf8')
await db.exec(networkMigration)
await db.exec(networkMigration)
async function net(action,payload={}){
 return (await db.query('select public.event_sales_network_api($1,$2::jsonb) as data',[action,JSON.stringify(payload)])).rows[0].data
}
async function myNetworkRow(user){
 await identity(user)
 return (await rpc('mine')).find(row=>row.event_id===networkEvent)
}
const rootNetwork=await myNetworkRow(bruno)
assert.ok(rootNetwork.network_token)
assert.equal(rootNetwork.id,oldInvite.id)
assert.equal(rootNetwork.commission_value,1000)
assert.equal(rootNetwork.network_bonus_cents,0)
await identity('','anon')
const publicNetwork=(await db.query('select public.event_sales_network_info($1) as info',[rootNetwork.network_token])).rows[0].info
assert.deepEqual(publicNetwork,{eventId:networkEvent,eventTitle:'Evento com indicações',promoterName:'João',available:true})
await assert.rejects(()=>net('request',{token:rootNetwork.network_token,name:'Visitante'}),/permission denied/)
await identity(bruno)
assert.equal((await net('status',{token:rootNetwork.network_token})).status,'registered')
await identity(buyer)
await assert.rejects(()=>net('list_requests',{eventId:networkEvent}),/permiss/i)

async function recruit(applicant,name,referrer){
 const token=referrer.network_token
 await identity(applicant)
 assert.equal((await net('status',{token})).status,'none')
 assert.equal((await net('request',{token,name})).status,'pending')
 assert.equal((await net('request',{token,name})).status,'pending')
 assert.ok(!(await rpc('mine')).some(row=>row.event_id===networkEvent))
 await identity(owner)
 const requests=await net('list_requests',{eventId:networkEvent})
 const request=requests.find(row=>row.name===name)
 assert.ok(request)
 assert.equal(request.referrer_name,referrer.invited_name)
 const terms={requestId:request.id,eventId:networkEvent,mode:'percent',value:1400}
 await assert.rejects(()=>net('approve_request',{...terms,eventId:tierEvent}))
 const approved=await net('approve_request',terms)
 assert.ok(approved.id)
 await identity(buyer)
 assert.equal((await net('status',{token})).invite,undefined)
 await assert.rejects(()=>rpc('join',{secret:approved.invite,accepted:true}))
 await identity(applicant)
 const authorized=await net('status',{token})
 assert.equal(authorized.status,'approved')
 assert.equal(authorized.invite,approved.invite)
 await rpc('join',{secret:authorized.invite,accepted:true})
 assert.equal((await net('status',{token})).status,'registered')
 return await myNetworkRow(applicant)
}

const mariaNetwork=await recruit(maria,'Maria',rootNetwork)
const pedroNetwork=await recruit(pedro,'Pedro',mariaNetwork)
const anaNetwork=await recruit(ana,'Ana',pedroNetwork)
await identity(maria)
await assert.rejects(()=>net('request',{token:anaNetwork.network_token,name:'Maria novamente'}))

async function networkOrder({number,seller,netAmount,quantity=1,payer=buyer,verified=true,status='approved',eventId=networkEvent}){
 const id='40000000-0000-4000-8000-'+String(number).padStart(12,'0')
 const paymentId='mp-network-'+number
 const total=netAmount+1000
 await db.exec('reset role')
 await db.query(`insert into orders(id,event_id,user_id,source,status,quantity,subtotal_cents,discount_cents,total_cents,payment_id) values ($1,$2,$3,$4,$5,$9,$6,200,$7,$8)`,[id,eventId,payer,'event-promoter:'+seller.referral_secret,status,netAmount+200,total,paymentId,quantity])
 if(verified){
  await db.query(`insert into payments values($1,'mercadopago',$2,'approved',$3,'BRL')`,[id,paymentId,total])
  await db.query(`insert into order_status_history values($1,'approved',now())`,[id])
 }
 return id
}
await networkOrder({number:301,seller:mariaNetwork,netAmount:10000})
const pedroOrder=await networkOrder({number:302,seller:pedroNetwork,netAmount:60000})
await networkOrder({number:303,seller:anaNetwork,netAmount:20000})
await networkOrder({number:304,seller:mariaNetwork,netAmount:99000,verified:false})
await networkOrder({number:305,seller:mariaNetwork,netAmount:99000,status:'pending'})
await networkOrder({number:306,seller:mariaNetwork,netAmount:99000,payer:maria})
await networkOrder({number:307,seller:mariaNetwork,netAmount:99000,payer:bruno})
assert.equal((await myNetworkRow(bruno)).network_bonus_cents,350)
assert.equal((await myNetworkRow(maria)).network_bonus_cents,400)
assert.equal((await myNetworkRow(pedro)).network_bonus_cents,100)
assert.equal((await myNetworkRow(ana)).network_bonus_cents,0)
assert.deepEqual((await myNetworkRow(bruno)).network_levels.map(level=>[level.level,level.bonus_cents,level.sales_cents]),[[1,50,10000],[2,300,60000]])

await db.exec('reset role')
await db.query(`insert into refunds values($1,61000,'approved')`,[pedroOrder])
assert.equal((await myNetworkRow(bruno)).network_bonus_cents,50)
assert.equal((await myNetworkRow(maria)).network_bonus_cents,100)
await identity(owner)
const organizerNetwork=(await rpc('list',{eventId:networkEvent})).find(row=>row.id===rootNetwork.id)
assert.ok(!organizerNetwork.network_token)
assert.equal(organizerNetwork.network_bonus_cents,50)
await rpc('toggle',{eventId:networkEvent,id:rootNetwork.id,active:false})
const disabledNetwork=await myNetworkRow(bruno)
assert.ok(!disabledNetwork.network_token)
assert.equal(disabledNetwork.network_bonus_cents,50)

const editEvent='20000000-0000-4000-8000-000000000005'
await db.exec('reset role')
await db.query(`insert into events(id,organization_id,title,slug) values($1,$2,'Evento com faixas editáveis','evento-faixas-editaveis')`,[editEvent,org])
await identity(owner)
const editInvite=await rpc('create',{eventId:editEvent,name:'Gabi',mode:'percent',value:1000})
await identity(maria)
await rpc('join',{secret:editInvite.invite,accepted:true})
async function editableRow() {
 await identity(maria)
 return (await rpc('mine')).find(row=>row.id===editInvite.id)
}
const saleLinkBefore=(await editableRow()).referral_secret
async function editableSale(number,quantity,status='approved') {
 const id='40000000-0000-4000-8000-'+String(number).padStart(12,'0')
 const paymentId='mp-edit-'+number
 const subtotal=10000*quantity
 const total=subtotal+120
 await db.exec('reset role')
 await db.query(`insert into orders(id,event_id,user_id,source,status,quantity,subtotal_cents,total_cents,payment_id) values($1,$2,$3,$4,$5,$6,$7,$8,$9)`,[id,editEvent,buyer,'event-promoter:'+saleLinkBefore,status,quantity,subtotal,total,paymentId])
 if(status==='approved'){
  await db.query(`insert into payments values($1,'mercadopago',$2,'approved',$3,'BRL')`,[id,paymentId,total])
  await db.query(`insert into order_status_history values($1,'approved',now())`,[id])
 }
 return {id,paymentId,total}
}
const earlier=await editableSale(401,2)
const inFlight=await editableSale(402,2,'pending')

const editMigration=await readFile(new URL('../supabase/migrations/035_event_sales_tier_agreements.sql',import.meta.url),'utf8')
await db.exec(editMigration)
await db.exec(editMigration)
const tierEdit={eventId:editEvent,id:editInvite.id,expectedRevision:null,expectedProposal:null}
const originalProposal=[{units:2,rateBps:1400}]
const revisedProposal=[{units:3,rateBps:1500}]
await identity(buyer)
await assert.rejects(()=>rpc('propose_tiers',{...tierEdit,tiers:originalProposal}))
await identity(owner)
await assert.rejects(()=>rpc('propose_tiers',{...tierEdit,eventId:networkEvent,tiers:originalProposal}))
await assert.rejects(()=>rpc('propose_tiers',{...tierEdit,tiers:[{units:3,rateBps:800}]}))
await rpc('propose_tiers',{...tierEdit,tiers:originalProposal})
let editRow=await editableRow()
const oldProposalId=editRow.pending_tier_change.id
assert.deepEqual(editRow.pending_tier_change.tiers,originalProposal)
assert.equal(editRow.commission_cents,2000)
assert.equal(editRow.referral_secret,saleLinkBefore)

await identity(owner)
await assert.rejects(()=>rpc('propose_tiers',{...tierEdit,tiers:revisedProposal}))
await rpc('propose_tiers',{...tierEdit,expectedProposal:oldProposalId,tiers:revisedProposal})
editRow=await editableRow()
const chosenId=editRow.pending_tier_change.id
assert.notEqual(chosenId,oldProposalId)
assert.deepEqual(editRow.pending_tier_change.tiers,revisedProposal)
const acceptance={id:editInvite.id,revisionId:chosenId,tiers:revisedProposal,accepted:true}
await assert.rejects(()=>rpc('accept_tiers',{...acceptance,revisionId:oldProposalId}))
await assert.rejects(()=>rpc('accept_tiers',{...acceptance,tiers:originalProposal}))
await assert.rejects(()=>rpc('accept_tiers',{...acceptance,accepted:false}))
await identity(buyer)
await assert.rejects(()=>rpc('accept_tiers',acceptance))
await identity(maria)
await rpc('accept_tiers',acceptance)
await rpc('accept_tiers',acceptance)
editRow=await editableRow()
assert.equal(editRow.tier_revision,chosenId)
assert.deepEqual(editRow.commission_tiers,revisedProposal)
assert.ok(!editRow.pending_tier_change)
assert.equal(editRow.orders.find(order=>order.id===earlier.id).commissionCents,2000)

await db.exec('reset role')
await db.query(`insert into payments values($1,'mercadopago',$2,'approved',$3,'BRL')`,[inFlight.id,inFlight.paymentId,inFlight.total])
await db.query(`update orders set status='approved' where id=$1`,[inFlight.id])
await db.query(`insert into order_status_history values($1,'approved',now())`,[inFlight.id])
editRow=await editableRow()
assert.equal(editRow.tickets,4)
assert.equal(editRow.orders.find(order=>order.id===inFlight.id).commissionCents,3000)
assert.equal(editRow.commission_cents,5000)

await identity(owner)
const clearTerms={...tierEdit,expectedRevision:chosenId,tiers:[]}
await rpc('propose_tiers',clearTerms)
editRow=await editableRow()
assert.deepEqual(editRow.pending_tier_change.tiers,[])
await identity(owner)
await rpc('withdraw_tier_change',{eventId:editEvent,id:editInvite.id,revisionId:editRow.pending_tier_change.id})
assert.ok(!(await editableRow()).pending_tier_change)
await identity(owner)
await rpc('propose_tiers',clearTerms)
editRow=await editableRow()
await rpc('accept_tiers',{...acceptance,revisionId:editRow.pending_tier_change.id,tiers:[]})
const later=await editableSale(403,1)
editRow=await editableRow()
assert.deepEqual(editRow.commission_tiers,[])
assert.equal(editRow.orders.find(order=>order.id===earlier.id).commissionCents,2000)
assert.equal(editRow.orders.find(order=>order.id===inFlight.id).commissionCents,3000)
assert.equal(editRow.orders.find(order=>order.id===later.id).commissionCents,1000)
assert.equal(editRow.referral_secret,saleLinkBefore)
assert.equal(editRow.commission_cents,6000)

await db.exec('reset role')
await db.query(`insert into refunds values($1,$2,'approved')`,[earlier.id,earlier.total])
editRow=await editableRow()
assert.equal(editRow.orders.find(order=>order.id===earlier.id).commissionCents,0)
assert.equal(editRow.orders.find(order=>order.id===inFlight.id).commissionCents,3000)
assert.equal(editRow.commission_cents,4000)

await identity(owner)
await rpc('propose_tiers',{
 eventId:tierEvent,id:tierInvite.id,tiers:[],expectedRevision:null,expectedProposal:null,
})
await identity(bruno)
const originalTierMember=(await rpc('mine')).find(row=>row.id===tierInvite.id)
assert.equal(originalTierMember.commission_cents,1600)
await rpc('accept_tiers',{
 id:tierInvite.id,revisionId:originalTierMember.pending_tier_change.id,tiers:[],accepted:true,
})
const originallyTiered=(await rpc('mine')).find(row=>row.id===tierInvite.id)
assert.deepEqual(originallyTiered.commission_tiers,[])
assert.equal(originallyTiered.commission_cents,1600)
assert.equal(originallyTiered.orders.find(order=>order.id===tierLater).commissionCents,1600)
await db.exec('reset role')
await db.query(`update orders set payment_id='verified-after-edit' where id=$1`,[unverified])
await db.query(`insert into payments values($1,'mercadopago','verified-after-edit','approved',66000,'BRL')`,[unverified])
await db.query(`insert into order_status_history values($1,'approved',now())`,[unverified])
await identity(bruno)
const verifiedAfterEdit=(await rpc('mine')).find(row=>row.id===tierInvite.id)
assert.equal(verifiedAfterEdit.orders.find(order=>order.id===unverified).commissionCents,6000)
assert.equal(verifiedAfterEdit.commission_cents,7600)
assert.equal((await myNetworkRow(maria)).network_bonus_cents,100)

await db.exec('reset role')
for(const path of [
 '036_event_sales_ticket_permissions.sql','037_event_sales_monthly_policy.sql',
 '038_event_sales_monthly_calculation.sql','039_event_sales_monthly_dashboard.sql','040_event_sales_licensees.sql',
]){
 const migration=await readFile(new URL('../supabase/migrations/'+path,import.meta.url),'utf8')
 await db.exec(migration)
 await db.exec(migration)
}
const legacyRoster=await myNetworkRow(bruno)
assert.deepEqual(legacyRoster.network_members.map(r=>[r.name,r.level,r.tickets,r.bonus_cents]),[
 ['Maria',1,1,50],['Pedro',2,0,0],
])
assert.ok(legacyRoster.network_members.every(r=>Object.keys(r).length===7))
await identity(owner)
assert.ok((await rpc('list',{eventId:networkEvent})).every(row=>row.network_members==null))
await db.exec('reset role')
async function service(name,action,payload){
 return (await db.query(`select public.${name}($1,$2::jsonb) as data`,[action,JSON.stringify(payload)])).rows[0].data
}
const permissions=(action,payload)=>service('event_sales_ticket_permissions_api',action,payload)
const monthlyConfig=(action,payload)=>service('event_sales_monthly_config',action,payload)
const monthlyReport=(action,payload)=>service('event_sales_monthly_report',action,payload)
const [roomA,roomB,unrelated]=[1,2,3].map(n=>'50000000-0000-4000-8000-'+String(n).padStart(12,'0'))
await db.query('insert into ticket_types values ($1,$4),($2,$4),($3,$5)',[roomA,roomB,unrelated,networkEvent,editEvent])
await identity(owner)
await rpc('toggle',{eventId:networkEvent,id:rootNetwork.id,active:true})
await assert.rejects(()=>permissions('set_event_rule',{eventId:networkEvent,ticketId:roomA,allowed:false}))
await identity(platformOwner)
await assert.rejects(()=>permissions('set_event_rule',{eventId:networkEvent,ticketIds:[roomA,unrelated],allowed:false}))
await permissions('set_event_rule',{eventId:networkEvent,ticketIds:[roomA,roomB],allowed:false})
await permissions('set_promoter_rule',{eventId:networkEvent,ticketId:roomA,promoterId:rootNetwork.id,allowed:true})
await identity('','anon')
const permitted=(await db.query('select event_sales_restricted_tickets($1,$2) as data',[networkEvent,rootNetwork.referral_secret])).rows[0].data
assert.deepEqual(permitted,{available:true,blocked_ticket_ids:[roomB]})
async function permittedOrder(number,ticket,seller){
 const id='40000000-0000-4000-8000-'+String(number).padStart(12,'0')
 await db.exec('reset role')
 return db.query(`insert into orders(id,event_id,ticket_type_id,user_id,source,status,quantity,subtotal_cents)
   values($1,$2,$3,$4,$5,'pending',1,1000)`,[id,networkEvent,ticket,buyer,seller?'event-promoter:'+seller.referral_secret:null])
}
await permittedOrder(501,roomA,rootNetwork)
await assert.rejects(()=>permittedOrder(502,roomB,rootNetwork),/não está disponível pelo link/)
await assert.rejects(()=>permittedOrder(503,roomA,mariaNetwork),/não está disponível pelo link/)
await permittedOrder(504,roomB,null)
await identity(platformOwner)
await permissions('set_promoter_rule',{eventId:networkEvent,ticketId:roomA,promoterId:rootNetwork.id,allowed:null})
await assert.rejects(()=>permittedOrder(505,roomA,rootNetwork),/não está disponível pelo link/)

await identity(owner)
await assert.rejects(()=>monthlyConfig('get',{eventId:networkEvent}))
await identity(platformOwner)
const termsMonthly=(await monthlyConfig('get',{eventId:networkEvent})).defaultTerms
assert.deepEqual(termsMonthly.rewards,[{units:50,title:'Combo de Jack'}])
await assert.rejects(()=>monthlyConfig('save',{eventId:networkEvent,terms:{...termsMonthly,first:[{units:0,rateBps:501}]}}))
const firstPolicy=(await monthlyConfig('save',{eventId:networkEvent,terms:termsMonthly})).current
const month=firstPolicy.effective_month.slice(0,7)
const nextPolicy=(await monthlyConfig('save',{eventId:networkEvent,terms:{...termsMonthly,rewards:[{units:60,title:'Combo especial'}]}})).future
assert.ok(nextPolicy.effective_month>firstPolicy.effective_month)
for(const [user,seller] of [[bruno,rootNetwork],[maria,mariaNetwork],[pedro,pedroNetwork],[ana,anaNetwork]]){
 await identity(user)
 const proposal=(await rpc('mine',{month})).find(r=>r.id===seller.id).monthly_agreement
 assert.equal(proposal.id,firstPolicy.id)
 assert.equal(proposal.accepted,false)
 await assert.rejects(()=>rpc('accept_monthly',{id:seller.id,policyId:firstPolicy.id,terms:{},accepted:true}))
 await rpc('accept_monthly',{id:seller.id,policyId:firstPolicy.id,terms:termsMonthly,accepted:true})
 const accepted=(await rpc('mine',{month})).find(r=>r.id===seller.id).monthly_agreement
 assert.equal(accepted.accepted,true)
}
await networkOrder({number:511,seller:rootNetwork,netAmount:29000,quantity:29})
let lifetime=(await myNetworkRow(bruno))
assert.equal(lifetime.monthly_commissions.own_cents,2900)
await networkOrder({number:512,seller:rootNetwork,netAmount:1000,quantity:1})
await networkOrder({number:513,seller:mariaNetwork,netAmount:70000,quantity:7})
const latestPedro=await networkOrder({number:514,seller:pedroNetwork,netAmount:50000,quantity:50})
await networkOrder({number:515,seller:anaNetwork,netAmount:100000,quantity:100})
lifetime=await myNetworkRow(bruno)
assert.equal(lifetime.monthly_commissions.own_cents,4500)
assert.equal(lifetime.monthly_commissions.first_cents,700)
assert.equal(lifetime.monthly_commissions.second_cents,2500)
assert.equal(lifetime.monthly_commissions.pending_cents,7700)
assert.equal(lifetime.monthly_commissions.available_cents,0)
assert.deepEqual(lifetime.network_members.map(r=>[r.name,r.level,r.tickets,r.rate_bps]),[['Maria',1,7,100],['Pedro',2,50,500]])
const ann=await myNetworkRow(ana),ped=await myNetworkRow(pedro),mar=await myNetworkRow(maria)
assert.equal(ann.monthly_commissions.own_cents,25000)
assert.equal(ped.monthly_commissions.first_cents,5000)
assert.equal(mar.monthly_commissions.second_cents,5000)
await assert.rejects(()=>monthlyReport('report',{eventId:networkEvent,month}))
await identity(platformOwner)
const report=await monthlyReport('report',{eventId:networkEvent,month})
assert.equal(report.closed,false)
assert.ok(report.gross_total_cents>report.net_ticket_cents)
assert.equal(report.revenue_cents,report.net_ticket_cents-report.commission_cents)
assert.deepEqual(report.rewards.map(r=>r.name).sort(),['Ana','Pedro'])
await assert.rejects(()=>monthlyReport('record_payment',{
 eventId:networkEvent,promoterId:rootNetwork.id,month,amountCents:1,reference:'Em aberto',
 requestId:'80000000-0000-4000-8000-000000000011',
}),/mês encerrar/)
await db.exec('reset role')
await db.query(`insert into refunds values($1,51000,'approved')`,[latestPedro])
const afterRefund=await myNetworkRow(bruno)
assert.equal(afterRefund.monthly_commissions.second_cents,0)
assert.equal(afterRefund.legacy_commissions.bonus_cents,50)

// Exercise historical reconciliation with a closed-month fixture in the same network.
await db.exec('reset role')
const closedPolicy=(await db.query(`insert into event_sales_monthly_policies(event_id,terms,effective_from,effective_month,created_by,created_at)
 select $1,$2::jsonb,m.at_date::timestamp at time zone 'America/Sao_Paulo',m.at_date,$3,m.at_date::timestamp at time zone 'America/Sao_Paulo'
 from (select (date_trunc('month',now() at time zone 'America/Sao_Paulo')-interval '1 month')::date at_date) m
 returning id,to_char(effective_month,'YYYY-MM') as month,effective_from`,[networkEvent,JSON.stringify(termsMonthly),platformOwner])).rows[0]
await db.query(`insert into event_sales_monthly_acceptances(policy_id,promoter_id,accepted_by,accepted_at) values($1,$2,$3,$4)`,[
 closedPolicy.id,rootNetwork.id,bruno,closedPolicy.effective_from,
])
const oldMonthlyOrder=await networkOrder({number:516,seller:rootNetwork,netAmount:20000,quantity:20})
await db.query(`update order_status_history set created_at=$2::timestamptz+interval '12 days' where order_id=$1`,[oldMonthlyOrder,closedPolicy.effective_from])
await identity(platformOwner)
const reportBeforePayment=await monthlyReport('report',{eventId:networkEvent,month:closedPolicy.month,promoterId:rootNetwork.id})
assert.equal(reportBeforePayment.closed,true)
assert.equal(reportBeforePayment.rows[0].available_cents,2000)
const payout={
 eventId:networkEvent,promoterId:rootNetwork.id,month:closedPolicy.month,amountCents:800,reference:'PIX-SINTETICO-1',
 requestId:'80000000-0000-4000-8000-000000000012',
}
const paid=await monthlyReport('record_payment',payout)
assert.equal((await monthlyReport('record_payment',payout)).id,paid.id)
await assert.rejects(()=>monthlyReport('record_payment',{...payout,reference:'pix-sintetico-1',requestId:'80000000-0000-4000-8000-000000000013'}),/comprovante já está registrado/)
await assert.rejects(()=>monthlyReport('record_payment',{...payout,amountCents:1201,reference:'Outro comprovante',requestId:'80000000-0000-4000-8000-000000000014'}),/excede o saldo/)
const reportAfterPayment=await monthlyReport('report',{eventId:networkEvent,month:closedPolicy.month,promoterId:rootNetwork.id})
assert.equal(reportAfterPayment.rows[0].available_cents,1200)
assert.equal(reportAfterPayment.rows[0].paid_cents,800)
assert.equal(reportAfterPayment.history.length,1)

await db.exec('reset role')
for(const migration of ['041_event_sales_next_event_goals.sql','042_event_sales_initial_rate.sql']){
 const sql=await readFile(new URL('../supabase/migrations/'+migration,import.meta.url),'utf8')
 await db.exec(sql)
 await db.exec(sql)
}

const phaseEvents=Array.from({length:5},(_,index)=>'20000000-0000-4000-8000-'+String(index+81).padStart(12,'0'))
const [olderEvent,qualifyingEvent,upgradedEvent,zeroEvent,afterZeroEvent]=phaseEvents
for(const [index,offset] of [-7,-4,-3,-2,7].entries()){
 const title=`Fase ${index}`
 await db.query(`insert into events(id,organization_id,title,slug,details) values ($1,$2,$3,$3,
   jsonb_build_object('date',((now() at time zone 'America/Sao_Paulo')::date+$4::integer)::text))`,[phaseEvents[index],org,title,offset])
}
const nextGoals=(action,payload)=>service('event_sales_next_event_goals_api',action,payload)
const levels=[{units:15,bonusBps:200,levelName:'Prata'},{units:50,bonusBps:500,levelName:'Ouro'}]
await identity(owner)
await assert.rejects(()=>nextGoals('save',{eventId:olderEvent,goals:levels}),/Administrador Geral/)
await identity(platformOwner)
await assert.rejects(()=>nextGoals('save',{eventId:olderEvent,goals:[{units:15,bonusBps:2501}]}))
assert.deepEqual((await nextGoals('save',{eventId:olderEvent,goals:levels})).goals,levels)
assert.deepEqual((await nextGoals('get',{eventId:upgradedEvent})).goals,levels)

async function createPhaseInvite(eventId){
 await identity(owner)
 return rpc('create',{eventId,name:'Bruno',mode:'percent',value:1000})
}
async function getPhase(eventId){
 await identity(bruno)
 return (await rpc('mine',{month})).find(row=>row.event_id===eventId)
}
async function enrollPhase(eventId){
 const enrollment=await createPhaseInvite(eventId)
 await identity(bruno)
 await rpc('join',{secret:enrollment.invite,accepted:true})
 return getPhase(eventId)
}
for(const [eventId,quantity,number] of [[olderEvent,50,601],[qualifyingEvent,15,602]]){
 const seller=await enrollPhase(eventId)
 await networkOrder({number,seller,quantity,eventId,netAmount:1000*quantity})
}
await identity(platformOwner)
const phasePolicy=(await monthlyConfig('save',{eventId:upgradedEvent,terms:termsMonthly})).current
const phaseInvite=await createPhaseInvite(upgradedEvent)
await identity(bruno)
const phasePreview=(await db.query('select public.event_sales_invite_info($1) as data',[phaseInvite.invite])).rows[0].data.monthlyAgreement
assert.equal(phasePreview.startingRateBps,1200)
assert.equal(phasePreview.bonusBps,200)
assert.equal(phasePreview.levelName,'Prata')
const joinPhase={secret:phaseInvite.invite,accepted:true,monthlyPolicyId:phasePolicy.id,monthlyTerms:termsMonthly}
await assert.rejects(()=>rpc('join',joinPhase),/comissão inicial ou o bônus mudou/)
await rpc('join',{...joinPhase,expectedStartingRateBps:1200,expectedBonusBps:200})
let phaseRow=await getPhase(upgradedEvent)
assert.equal(phaseRow.monthly_agreement.bonusBps,200)
assert.equal(phaseRow.monthly_commissions.starting_rate_bps,1200)
assert.equal(phaseRow.monthly_commissions.level_name,'Prata')
assert.deepEqual(phaseRow.next_event_levels,levels)
for(const [number,quantity,commission] of [[603,29,3480],[604,1,5100],[605,70,25000]]){
 await networkOrder({number,seller:phaseRow,quantity,eventId:upgradedEvent,netAmount:1000*quantity})
 phaseRow=await getPhase(upgradedEvent)
 assert.equal(phaseRow.monthly_commissions.own_cents,commission)
}
assert.equal(phaseRow.next_event_progress_units,100)

await enrollPhase(zeroEvent)
await identity(platformOwner)
await monthlyConfig('save',{eventId:afterZeroEvent,terms:termsMonthly})
const laterInvite=await createPhaseInvite(afterZeroEvent)
await identity(bruno)
const resetPreview=(await db.query('select public.event_sales_invite_info($1) as data',[laterInvite.invite])).rows[0].data.monthlyAgreement
assert.equal(resetPreview.startingRateBps,1000)
assert.equal(resetPreview.bonusBps,0)
await rpc('join',{secret:laterInvite.invite,accepted:true,monthlyPolicyId:resetPreview.id,monthlyTerms:resetPreview.terms})

const earlyEvents=['20000000-0000-4000-8000-000000000086','20000000-0000-4000-8000-000000000087']
const [earlyEvent,overlappingEvent]=earlyEvents
for(const [index,eventId] of earlyEvents.entries()){
 await db.exec('reset role')
 await db.query(`insert into events(id,organization_id,title,slug,details) values ($1,$2,$3,$3,
   jsonb_build_object('date',((now() at time zone 'America/Sao_Paulo')::date+$4::integer)::text))`,[eventId,org,`Antecipa ${index}`,14+index*7])
 await identity(platformOwner)
 await monthlyConfig('save',{eventId,terms:termsMonthly})
}
for(const eventId of [overlappingEvent,earlyEvent]){
 const invitation=await createPhaseInvite(eventId)
 await identity(bruno)
 const preview=(await db.query('select public.event_sales_invite_info($1) as data',[invitation.invite])).rows[0].data.monthlyAgreement
 assert.equal(preview.bonusBps,0)
 await rpc('join',{secret:invitation.invite,accepted:true,monthlyPolicyId:preview.id,monthlyTerms:preview.terms})
}
await networkOrder({number:606,seller:await getPhase(afterZeroEvent),quantity:15,eventId:afterZeroEvent,netAmount:15000})
await networkOrder({number:607,seller:await getPhase(earlyEvent),quantity:1,eventId:earlyEvent,netAmount:1000})
await db.query(`update events set details=jsonb_build_object('date',((now() at time zone 'America/Sao_Paulo')::date-1)::text) where id=$1`,[afterZeroEvent])
const earlyRow=await getPhase(earlyEvent)
assert.equal(earlyRow.monthly_agreement.bonusAvailable,true)
assert.equal(earlyRow.monthly_agreement.bonusBps,200)
assert.equal(earlyRow.monthly_commissions.own_cents,100)
assert.equal((await getPhase(overlappingEvent)).monthly_agreement.bonusAvailable,false)
const confirmBonus={id:earlyRow.id,policyId:earlyRow.monthly_agreement.id,terms:termsMonthly,accepted:true,expectedStartingRateBps:1200,expectedBonusBps:200}
await assert.rejects(()=>rpc('accept_monthly',{...confirmBonus,expectedBonusBps:500}),/comissão inicial ou o bônus mudou/)
await rpc('accept_monthly',confirmBonus)
await rpc('accept_monthly',confirmBonus)
assert.equal((await getPhase(earlyEvent)).monthly_commissions.own_cents,120)
await identity(platformOwner)
await nextGoals('save',{eventId:earlyEvent,goals:[{units:15,bonusBps:700}]})
assert.equal((await getPhase(earlyEvent)).monthly_agreement.bonusBps,200)
await db.exec('reset role')
await db.query('update events set published=false where id=$1',[earlyEvent])
assert.equal((await getPhase(overlappingEvent)).monthly_agreement.bonusBps,0)
assert.equal((await myNetworkRow(maria)).monthly_commissions.second_cents,5000)

await db.exec('reset role')
const referralCommissionMigration=await readFile(new URL('../supabase/migrations/043_event_sales_referral_commission.sql',import.meta.url),'utf8')
await db.exec(referralCommissionMigration)
await db.exec(referralCommissionMigration)
const inheritanceEvent='20000000-0000-4000-8000-000000000088'
await db.query("insert into events(id,organization_id,title,slug) values ($1,$2,'Evento com faixas herdadas','evento-faixas-herdadas')",[inheritanceEvent,org])
const initialTiers=[{units:30,rateBps:1500},{units:50,rateBps:2000}]
const agreedTiers=[{units:30,rateBps:1600},{units:50,rateBps:2100}]
const pendingTiers=[{units:30,rateBps:1700},{units:50,rateBps:2200}]
const inviteTerms=async secret=>(await db.query('select public.event_sales_invite_info($1) as data',[secret])).rows[0].data
await identity(owner)
const parentInvite=await rpc('create_tiered',{eventId:inheritanceEvent,name:'João',mode:'percent',value:1000,tiers:initialTiers})
await identity(bruno)
await rpc('join',{secret:parentInvite.invite,accepted:true,acceptanceTerms:(await inviteTerms(parentInvite.invite)).acceptanceTerms})
const parentRow=(await rpc('mine')).find(row=>row.id===parentInvite.id)
const change={eventId:inheritanceEvent,id:parentRow.id,expectedProposal:null}
await identity(platformOwner)
const agreedRevision=await rpc('propose_tiers',{...change,expectedRevision:null,tiers:agreedTiers})
await identity(bruno)
await rpc('accept_tiers',{id:parentRow.id,revisionId:agreedRevision.id,accepted:true,tiers:agreedTiers})
await identity(platformOwner)
const pendingRevision=await rpc('propose_tiers',{...change,expectedRevision:agreedRevision.id,tiers:pendingTiers})

await identity(maria)
await net('request',{token:parentRow.network_token,name:'Maria'})
await assert.rejects(()=>net('list_requests',{eventId:inheritanceEvent}),/permissão/)
await identity(platformOwner)
const [referralRequest]=await net('list_requests',{eventId:inheritanceEvent})
const inherited={mode:'percent',value:1000,tiers:agreedTiers}
assert.deepEqual(referralRequest.inherited_commission,inherited)
const approval={eventId:inheritanceEvent,requestId:referralRequest.id}
await identity(maria)
await assert.rejects(()=>net('approve_request',approval),/permissão/)
await identity(platformOwner)
await assert.rejects(()=>net('approve_request',{...approval,expectedCommission:{...inherited,tiers:pendingTiers}}),/faixas de quem indicou mudaram/)
const inheritedInvite=await net('approve_request',{...approval,expectedCommission:inherited})

await identity(bruno)
await rpc('accept_tiers',{id:parentRow.id,revisionId:pendingRevision.id,accepted:true,tiers:pendingTiers})
await identity(platformOwner)
assert.deepEqual(await net('approve_request',{...approval,expectedCommission:inherited}),inheritedInvite)
await identity(maria)
const inheritedTerms=await inviteTerms(inheritedInvite.invite)
assert.deepEqual(inheritedTerms.tiers,agreedTiers)
assert.equal(inheritedTerms.value,1000)
await rpc('join',{secret:inheritedInvite.invite,accepted:true,acceptanceTerms:inheritedTerms.acceptanceTerms})
assert.deepEqual((await rpc('mine')).find(row=>row.id===inheritedInvite.id).commission_tiers,agreedTiers)

await identity(pedro)
await net('request',{token:parentRow.network_token,name:'Pedro'})
await identity(platformOwner)
const [customRequest]=await net('list_requests',{eventId:inheritanceEvent})
assert.deepEqual(customRequest.inherited_commission.tiers,pendingTiers)
const customTiers=[{units:25,rateBps:1750}]
const customInvite=await net('approve_request',{eventId:inheritanceEvent,requestId:customRequest.id,mode:'percent',value:1200,tiers:customTiers})
const customTerms=await inviteTerms(customInvite.invite)
assert.equal(customTerms.value,1200)
assert.deepEqual(customTerms.tiers,customTiers)

await identity(bruno)
const beforeAdminNetwork=await myNetworkRow(bruno)
await db.exec('reset role')
const adminNetworkMigration=await readFile(new URL('../supabase/migrations/044_event_sales_admin_network_progress.sql',import.meta.url),'utf8')
await db.exec(adminNetworkMigration)
await db.exec(adminNetworkMigration)

await identity(buyer)
await assert.rejects(()=>rpc('list',{eventId:networkEvent}),/permiss[aã]o/)
await assert.rejects(()=>rpc('by_promoter',{userId:bruno}),/Administrador Geral/)
await assert.rejects(()=>db.query('select public.event_sales_admin_monthly_members($1,$2,$3::uuid[])',[networkEvent,month+'-01',[rootNetwork.id]]),/permission denied/)
await assert.rejects(()=>db.query("select public.event_sales_promoters_api_v042('mine','{}')"),/permission denied/)
await identity(owner)
await assert.rejects(()=>rpc('by_promoter',{userId:bruno}),/Administrador Geral/)
const organizerView=(await rpc('list',{eventId:networkEvent,month})).find(row=>row.id===rootNetwork.id)
assert.equal(organizerView.network_token,rootNetwork.network_token)
assert.equal(organizerView.monthly_network_accepted,true)
assert.deepEqual(organizerView.network_members.map(({monthly_accepted:_monthlyAccepted,...member})=>member),beforeAdminNetwork.network_members)
assert.ok(organizerView.network_members.every(member=>member.monthly_accepted))
assert.equal(organizerView.network_members.find(member=>member.id===pedroNetwork.id).tickets,0)
assert.equal(organizerView.network_members.find(member=>member.id===pedroNetwork.id).bonus_cents,0)

await identity(platformOwner)
const adminView=(await rpc('by_promoter',{userId:bruno,month})).find(row=>row.id===rootNetwork.id)
assert.equal(adminView.network_token,rootNetwork.network_token)
assert.deepEqual(adminView.network_members,organizerView.network_members)
const adminClosedView=(await rpc('by_promoter',{userId:bruno,month:closedPolicy.month})).find(row=>row.id===rootNetwork.id)
assert.equal(adminClosedView.monthly_network_accepted,true)
assert.ok(adminClosedView.network_members.every(member=>!member.monthly_accepted&&member.tickets===0&&member.bonus_cents===0))

await identity(bruno)
const personalView=(await rpc('mine',{month})).find(row=>row.id===rootNetwork.id)
assert.deepEqual(personalView.network_members,adminView.network_members)
const personalClosedView=(await rpc('mine',{month:closedPolicy.month})).find(row=>row.id===rootNetwork.id)
assert.deepEqual(personalClosedView.network_members,adminClosedView.network_members)
await identity(owner)
const legacyAdmin=(await rpc('list',{eventId:inheritanceEvent})).find(row=>row.id===parentRow.id)
assert.equal(legacyAdmin.network_token,parentRow.network_token)
assert.equal(legacyAdmin.network_members,undefined)

await rpc('toggle',{eventId:networkEvent,id:rootNetwork.id,active:false})
const disabledAdminView=(await rpc('list',{eventId:networkEvent,month})).find(row=>row.id===rootNetwork.id)
assert.equal(disabledAdminView.network_token,undefined)
assert.deepEqual(disabledAdminView.network_members,organizerView.network_members)
await identity('','anon')
await assert.rejects(()=>rpc('by_promoter',{userId:bruno}),/permission denied/)
assert.equal((await inviteTerms(inheritedInvite.invite)).network_token,undefined)

await db.close();console.log('PASS: ticket restrictions, commissions, rewards, refunds, next-event goals, inherited referral tiers, and authorized network progress.')
