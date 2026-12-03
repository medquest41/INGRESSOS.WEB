import {readFile} from 'node:fs/promises'
import assert from 'node:assert/strict'
import {pathToFileURL} from 'node:url'
const {PGlite}=await import(process.env.PGLITE_MODULE?pathToFileURL(process.env.PGLITE_MODULE).href:'@electric-sql/pglite')
const db=new PGlite()
await db.exec(`create role anon;create role authenticated;create schema auth;grant usage on schema auth to anon,authenticated;
create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;
create table auth.users(id uuid primary key,email text,email_confirmed_at timestamptz,is_anonymous boolean default false);
create table profiles(id uuid primary key,role text,active boolean,organization_id uuid);
create table events(id uuid primary key,organization_id uuid,title text,slug text,published boolean not null default true,archived boolean default false);
create table orders(id uuid primary key,user_id uuid,event_id uuid references events(id),source text,status text,quantity integer,subtotal_cents bigint,discount_cents bigint default 0,payment_review boolean default false,created_at timestamptz default now(),total_cents integer,payment_id text,test_archived_at timestamptz);
create table payments(order_id uuid references orders(id),provider text,provider_id text unique,status text,amount_cents integer,currency text);
create table refunds(order_id uuid references orders(id),amount_cents integer,status text);
create table order_status_history(order_id uuid references orders(id),to_status text,created_at timestamptz);`)
await db.exec(await readFile(new URL('../supabase/migrations/024_event_sales_promoters.sql',import.meta.url),'utf8'))
const owner='10000000-0000-4000-8000-000000000001',bruno='10000000-0000-4000-8000-000000000002',buyer='10000000-0000-4000-8000-000000000003',event='20000000-0000-4000-8000-000000000001',other='20000000-0000-4000-8000-000000000002',org='30000000-0000-4000-8000-000000000001'
const platformOwner='10000000-0000-4000-8000-000000000004',otherAdmin='10000000-0000-4000-8000-000000000005'
await db.query(`insert into auth.users(id,email,email_confirmed_at) values ($1,'owner@example.test',now()),($2,'bruno@example.test',now()),($3,'buyer@example.test',now()),($4,'ingressosaltatemporada@gmail.com',now()),($5,'admin@example.test',now())`,[owner,bruno,buyer,platformOwner,otherAdmin])
await db.query(`insert into profiles values ($1,'organizador',true,$6),($2,'cliente',true,null),($3,'cliente',true,null),($4,'admin',true,null),($5,'admin',true,null)`,[owner,bruno,buyer,platformOwner,otherAdmin,org])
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
 ['020_promoter_program.sql','promoter_require_owner']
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

await db.close();console.log('PASS: SQL authorization, sales attribution, flat commissions, and progressive tier boundaries, confirmations and reversals.')
