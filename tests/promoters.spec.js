import {test,expect} from './support/offline-network'
import {readFile} from 'node:fs/promises'
import {randomUUID} from 'node:crypto'
import {defaultEvents} from '../src/data/defaultEvents.js'
const org='20000000-0000-4000-8000-000000000001',eventId='30000000-0000-4000-8000-000000000001',batch='40000000-0000-4000-8000-000000000001',userId='10000000-0000-4000-8000-000000000001',base=defaultEvents[0]
async function mockApi(page,{role='cliente',price=0,error=false,owner=false,signupDuplicate=false,accountRows=[],eventWhatsapp,eventDetails={},ticketDetails={}}={}){
 const calls=[],orders=[];let logged=false
 const profile={id:userId,email:owner?'ingressosaltatemporada@gmail.com':role==='admin'?'medquest41@gmail.com':'cliente@example.test',name:'Cliente Teste',created_at:'2026-10-01T12:00:00Z',role,active:true,organization_id:role==='cliente'?null:org,organizations:{name:'Empresa A'}}
 const user={id:userId,email:profile.email,aud:'authenticated',role:'authenticated',email_confirmed_at:new Date().toISOString(),app_metadata:{provider:'email'},user_metadata:{name:profile.name}}
 const token='eyJhbGciOiJIUzI1NiJ9.'+Buffer.from(JSON.stringify({sub:userId,role:'authenticated',exp:Math.floor(Date.now()/1000)+3600})).toString('base64url')+'.synthetic-signature'
 await page.route('https://*.supabase.co/**',async route=>{
  const request=route.request(),url=new URL(request.url()),p=url.pathname,body=request.postDataJSON();calls.push({path:p,body,url:request.url()})
  const send=(data,status=200)=>route.fulfill({status,contentType:'application/json',body:JSON.stringify(data)})
  if(p==='/auth/v1/token'){logged=true;return send({access_token:token,refresh_token:'synthetic-refresh',expires_in:3600,expires_at:Math.floor(Date.now()/1000)+3600,token_type:'bearer',user})}
  if(p==='/auth/v1/user'){if(request.method()==='PUT')return send({user});return send(user)}
  if(p==='/auth/v1/logout'){logged=false;return send({})}
  if(p==='/auth/v1/signup')return send({user:{...user,id:randomUUID(),identities:signupDuplicate?[]:[{provider:'email'}]},session:null})
  if(p==='/rest/v1/rpc/prepare_account_invite')return send({status:'pending',invitationId:'80000000-0000-4000-8000-000000000001'});
  if(p==='/functions/v1/payments'&&body.action==='capabilities')return send({status:'available',cardEnabled:false,version:'17.2'});
  if(p==='/auth/v1/recover')return send({})
  if(p==='/rest/v1/profiles')return send(url.searchParams.has('id')?profile:[profile,...accountRows])
  if(p==='/rest/v1/organizations')return send([{id:org,name:'Empresa A',active:true}])
  if(p==='/rest/v1/events'){
   if(error)return send({code:'PGRST205',message:'Tabela não disponível'},404)
   return send([{id:eventId,slug:'reveillon-exclusive-2027',title:base.title,published:true,archived:false,organization_id:org,fee_rate:0.1,details:{...base,...eventDetails,...(eventWhatsapp?{whatsapp:eventWhatsapp}:{})},organizations:{name:'Empresa A'},ticket_types:[{id:batch,event_id:eventId,name:'Pista',sector:'Pista',batch:'1º lote',type:'individual',...ticketDetails,capacity:5,price_cents:price,active:true,position:0,sequential:false}]}])
  }
  if(p==='/rest/v1/rpc/catalog_stock')return send([{id:batch,remaining:5-orders.length,open:true}])
  if(p==='/rest/v1/rpc/event_sales_restricted_tickets')return send({available:true,blocked_ticket_ids:[]})
  if(p==='/rest/v1/orders')return send(logged?orders:[])
  if(p==='/rest/v1/rpc/quote_order'){
   const subtotal=price*Number(body.units)/100,discount=body.coupon_code==='PROMO'?subtotal*.1:0,fee=(subtotal-discount)*.1
   return send({subtotal,discount,fee,total:subtotal-discount+fee})
  }
  if(p==='/rest/v1/rpc/create_order'){
   const id=randomUUID(),total=price*body.units*1.1
   orders.push({id,user_id:userId,event_id:eventId,ticket_type_id:batch,quantity:body.units,status:price===0?'approved':'pending',total_cents:total,subtotal_cents:price*body.units,discount_cents:0,fee_cents:price*body.units*.1,buyer:body.buyer_data,source:body.referral,campaign:body.campaign_name,created_at:new Date().toISOString(),expires_at:new Date(Date.now()+900000).toISOString(),snapshot:{eventTitle:base.title,eventImage:base.image,eventDate:base.date,eventTime:base.time,ticketName:'Pista',batch:'1º lote'},tickets:price===0?[{id:randomUUID(),code:randomUUID(),used_at:null,cancelled:false}]:[]})
   return send(id)
  }
  if(p==='/rest/v1/rpc/cancel_order'){const o=orders.find(o=>o.id===body.purchase_id);o.status='cancelled';return send(null)}
  if(p==='/rest/v1/rpc/check_in'){
   const ticket=orders.flatMap(o=>o.tickets).find(t=>t.code===body.ticket_code);if(!ticket)return send('invalid');if(ticket.used_at)return send('used');ticket.used_at=new Date().toISOString();return send('valid')
  }
  if(p==='/rest/v1/rpc/save_event')return send(body.payload.id)
  if(p.startsWith('/rest/v1/'))return send([])
  throw new Error('Unexpected mocked endpoint: '+p)
 })
 return {calls,orders,profile}
}
async function dismissAccountWelcome(page){
 const close=page.locator('dialog.account-welcome[open]').getByRole('button',{name:'Fechar boas-vindas',exact:true})
 await page.addLocatorHandler(close,button=>button.evaluateAll(([visible])=>visible?.click()),{times:1})
}
async function login(page,role='cliente',destination='/ingressos'){
 await dismissAccountWelcome(page)
 await page.goto('/login?returnTo=%2Fpromotores')
 await page.getByLabel('E-mail',{exact:true}).fill(role==='admin'?'medquest41@gmail.com':'cliente@example.test')
 await page.getByLabel('Senha',{exact:true}).fill('Synthetic-Test-123')
 await page.getByRole('button',{name:'Entrar',exact:true}).click();await expect(page).toHaveURL(/\/promotores$/)
 if(destination!=='/promotores')await page.goto(destination)
}
async function reviewedLegal(page,ready=true){
 const drafts=JSON.parse(await readFile(new URL('../src/legal/documents.json',import.meta.url),'utf8'))
 const documents=Object.entries(drafts).map(([slug,d])=>({slug,version:d.content.version,content:d.canonical,content_hash:d.hash,published:ready}))
 await page.route('https://*.supabase.co/rest/v1/legal_config*',route=>route.fulfill({contentType:'application/json',body:JSON.stringify({company:{legalName:'Empresa de teste',address:'Endereço fictício de teste',tradeName:'Ingressos Experiences',cnpj:'65.586.495/0001-28',supportEmail:'support@example.test',privacyEmail:'privacy@example.test',legalEmail:'legal@example.test',reviewed:ready},active_versions:Object.fromEntries(documents.map(d=>[d.slug,d.version])),enforce_signup:ready,program_enabled:false})}))
 await page.route('https://*.supabase.co/rest/v1/legal_documents*',route=>route.fulfill({contentType:'application/json',body:JSON.stringify(ready?documents:[])}))
 return documents
}

const rate='70000000-0000-4000-8000-000000000001',token='a'.repeat(64)
async function program(page,{enabled=true,profile=null,owner=false,validLink=true,rates=[]}={}){
 const state={calls:[],profile,enabled};
 const info=()=>({enabled:state.enabled,rateVersion:rate,firstRateBps:500,recurringRateBps:400,firstEvents:15})
 const dashboard=target=>({owner,program:info(),profile:state.profile,rates,promoters:owner&&!target?[{user_id:userId,display_name:'DJ Aurora',email:'dj@example.test',status:'approved'}]:[],referrals:profile?[{organization_id:org,name:'Organizador Indicado',created_at:'2026-10-01T12:00:00Z'}]:[],events:profile?[{id:eventId,title:'Evento Indicado',ordinal:16,rate_bps:400,commission_cents:400,reconciled_at:'2026-10-09T12:00:00Z',needs_reconciliation:false}]:[],entries:profile?[{id:'entry-1',event_id:eventId,revision:1,net_fee_cents:10000,commission_delta_cents:400,total_commission_cents:400,reason:'Apuração financeira concluída'}]:[],payments:[],balanceCents:400,audit:[],page:0})
 await page.route('https://*.supabase.co/rest/v1/rpc/promoter_*',route=>{const method=route.request().url().split('/').at(-1),args=route.request().postDataJSON();state.calls.push({method,args});let data=null;
 if(method==='promoter_program_info')data=info();else if(method==='promoter_admin_directory')data={promoters:owner?[{user_id:userId,display_name:'DJ Aurora',name:'Pessoa Teste',cpf:'52998224725',created_at:'2026-10-01T12:00:00Z',email:'dj@example.test',status:'approved'}]:[]};else if(method==='promoter_dashboard')data=dashboard(args.target);else if(method==='promoter_link_info')data=validLink&&state.enabled?{valid:true,name:'DJ Aurora'}:null;else if(method==='promoter_apply')state.profile={...args,user_id:userId,status:'pending'};else if(method==='promoter_set_enabled')state.enabled=args.enabled;
 return route.fulfill({contentType:'application/json',body:JSON.stringify(data)})});return state;
}
const djProfile={user_id:userId,display_name:'DJ Aurora',status:'approved',link_token:token,email:'dj@example.test',phone:'45999999999',pix_kind:'email',pix_key:'dj@example.test',pix_holder:'DJ Aurora',rate_version:rate}
for(const viewport of [{name:'desktop',width:1366,height:900},{name:'mobile',width:390,height:844}]){
 test.describe(viewport.name,()=>{
 test.use({viewport:{width:viewport.width,height:viewport.height}})
 test('public chooser opens direct signup and promoter login at the top',async({page})=>{
 await mockApi(page);await reviewedLegal(page);await program(page);await page.goto('/promotores');await page.getByRole('button',{name:'Somente essenciais'}).click();
 await page.getByRole('button',{name:'Quero ser promotor →',exact:true}).click();await expect(page.getByRole('dialog')).toBeVisible();await page.screenshot({path:'test-results/promoter-choices-'+viewport.name+'.png'});
 await page.getByRole('link',{name:/Criar conta como promotor/}).click();await expect(page.getByRole('heading',{name:'Criar minha conta de promotor',exact:true})).toBeVisible();await expect(page.getByLabel('Confirmar e-mail',{exact:true})).toHaveCount(0);expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);expect(await page.evaluate(()=>scrollY)).toBe(0);await page.screenshot({path:'test-results/promoter-signup-'+viewport.name+'.png',fullPage:true});
 await page.goto('/promotores');await page.getByRole('button',{name:'Quero ser promotor →',exact:true}).click();await page.getByRole('link',{name:/Cadastrar minha conta como promotor/}).click();await expect(page.getByRole('heading',{name:'Entrar como promotor',exact:true})).toBeVisible();await expect(page).toHaveURL(/participar%3D1/);
 await page.goto('/promotores');await page.getByRole('button',{name:'Quero ser promotor →',exact:true}).click();await page.keyboard.press('Escape');await expect(page.getByRole('dialog')).not.toBeVisible();await page.getByRole('button',{name:'Quero ser promotor →',exact:true}).click();await page.getByRole('link',{name:/Entrar no meu painel de promotor/}).click();await expect(page.getByRole('heading',{name:'Entrar como promotor',exact:true})).toBeVisible();await expect(page).toHaveURL(/returnTo=%2Fpromotores$/);
 })
 test('existing signup directs to login without claiming an email was sent',async({page})=>{
 await mockApi(page,{signupDuplicate:true});await reviewedLegal(page);await program(page);await page.goto('/login?cadastro=1&returnTo=%2Fpromotores%3Fparticipar%3D1');await page.getByRole('button',{name:'Somente essenciais'}).click();await page.getByLabel('Seu nome',{exact:true}).fill('Pessoa Teste');await page.getByLabel('E-mail',{exact:true}).fill('existente@example.test');await page.getByLabel('Senha',{exact:true}).fill('Synthetic-Password-123');await page.getByLabel('CPF',{exact:true}).fill('52998224725');await page.getByLabel('Data de nascimento',{exact:true}).fill('1990-01-01');await page.getByLabel('Celular com DDD',{exact:true}).fill('45999999999');await page.getByRole('checkbox',{name:/Li e concordo/}).check();await page.getByRole('button',{name:'Criar conta',exact:true}).click();await expect(page.getByRole('status').filter({hasText:'Você já possui uma conta.'})).toBeVisible();await expect(page.getByRole('heading',{name:'Entrar como promotor',exact:true})).toBeVisible();await expect(page.getByRole('button',{name:'Entrar na minha conta',exact:true})).toBeVisible();await expect(page.getByLabel('E-mail',{exact:true})).toHaveValue('existente@example.test');await expect(page.getByLabel('Senha',{exact:true})).toHaveValue('');await expect(page.getByRole('button',{name:'Esqueci minha senha',exact:true})).toBeVisible();await expect(page).toHaveURL(/participar%3D1/);
 })
 test('organizer sees own approved promoter link in existing dashboard',async({page,context})=>{
 await context.grantPermissions(['clipboard-read','clipboard-write']);await mockApi(page,{role:'organizador'});await reviewedLegal(page);await program(page,{profile:djProfile});await page.goto('/login');await page.getByRole('button',{name:'Somente essenciais'}).click();await page.getByLabel('E-mail',{exact:true}).fill('cliente@example.test');await page.getByLabel('Senha',{exact:true}).fill('Synthetic-Test-123');await page.getByRole('button',{name:'Entrar',exact:true}).click();await page.goto('/admin?tab=dashboard');const card=page.getByRole('region',{name:'Minha conta de promotor'});await expect(card.getByLabel('Link para cadastrar baladas',{exact:true})).toHaveValue(new RegExp('/indicacao/'+token));await card.getByRole('button',{name:'Copiar meu link de promotor',exact:true}).click();await expect(card.getByText('Link copiado!',{exact:true})).toBeVisible();await expect(card.getByLabel('Link para cadastrar baladas',{exact:true})).toHaveCSS('display','block');await card.screenshot({path:'test-results/promoter-link-card-'+viewport.name+'.png'});expect(await page.evaluate(()=>navigator.clipboard.readText())).toContain(token);expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
 })
 test('owner sees promoter earnings menu and can copy own link from overview',async({page,context},testInfo)=>{
  await context.grantPermissions(['clipboard-read','clipboard-write'])
  await mockApi(page,{role:'admin',owner:true})
  await reviewedLegal(page)
  await program(page,{profile:djProfile,owner:true})
  await dismissAccountWelcome(page)
  const dashboard='/admin?tab=dashboard'
  await page.goto('/login?returnTo='+encodeURIComponent(dashboard))
  await page.getByRole('button',{name:'Somente essenciais'}).click()
  await page.getByLabel('E-mail',{exact:true}).fill('ingressosaltatemporada@gmail.com')
  await page.getByLabel('Senha',{exact:true}).fill('Synthetic-Test-123')
  await page.getByRole('button',{name:'Entrar',exact:true}).click()
  await expect(page).toHaveURL(url=>url.pathname+url.search===dashboard)
  await expect(page.getByRole('link',{name:/Ganhos dos promotores/})).toHaveAttribute('href','/admin/promotores')
  const card=page.getByRole('region',{name:'Minha conta de promotor'})
  await card.getByRole('button',{name:'Copiar meu link de promotor',exact:true}).click()
  await expect(card.getByText('Link copiado!',{exact:true})).toBeVisible()
  await expect(card.getByRole('textbox',{name:'Link para cadastrar baladas',exact:true})).toHaveCSS('display','block')
  await card.screenshot({path:testInfo.outputPath('promoter-link-card-'+viewport.name+'.png')})
  expect(await page.evaluate(()=>navigator.clipboard.readText())).toContain('/indicacao/'+token)
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true)
 })
 test('owner opens promoters from accounts, searches CPF and reads event commission details',async({page})=>{
 await mockApi(page,{role:'admin',owner:true});await reviewedLegal(page);await program(page,{profile:djProfile,owner:true});await page.goto('/login');await page.getByRole('button',{name:'Somente essenciais'}).click();await page.getByLabel('E-mail',{exact:true}).fill('ingressosaltatemporada@gmail.com');await page.getByLabel('Senha',{exact:true}).fill('Synthetic-Test-123');await page.getByRole('button',{name:'Entrar',exact:true}).click();await page.goto('/admin?tab=team');await expect(page.getByText(/Data de cadastro:/)).toBeVisible();await page.getByRole('button',{name:'Ver promotores',exact:true}).click();const panel=page.getByRole('region',{name:'Consulta de promotores'});await panel.getByLabel('Pesquisar por nome ou CPF').fill('00000000000');await expect(panel.getByText('Nenhum promotor encontrado.')).toBeVisible();await panel.getByLabel('Pesquisar por nome ou CPF').fill('529.982.247-25');await panel.getByRole('button',{name:/DJ Aurora/}).click();await expect(panel.getByText('Evento Indicado',{exact:true})).toBeVisible();await expect(panel.getByText('Comissão: R$ 4,00',{exact:true})).toBeVisible();await panel.locator('summary').filter({hasText:'Evento Indicado'}).click();await expect(panel.getByText('Taxa líquida usada no cálculo',{exact:true})).toBeVisible();await expect(panel.getByText('R$ 100,00',{exact:true})).toBeVisible();await expect(panel.getByText('4%',{exact:true})).toBeVisible();expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);await page.screenshot({path:'test-results/accounts-promoters-'+viewport.name+'.png',fullPage:true});
 })
 test('home shows access for visitors and only own panel for signed-in accounts',async({page})=>{
 await mockApi(page,{role:'organizador'});await reviewedLegal(page);await program(page);await page.goto('/');await page.getByRole('button',{name:'Somente essenciais'}).click();const actions=page.locator('.topbar-actions');await expect(actions.getByRole('link',{name:'Entrar ou cadastrar',exact:true})).toHaveAttribute('href',/login/);await expect(actions.getByRole('link',{name:/Meu painel/})).toHaveCount(0);await login(page,'cliente','/');await expect(actions.getByRole('link',{name:/Entrar/})).toHaveCount(0);const panel=actions.getByRole('link',{name:/Meu painel/});await expect(panel).toHaveAttribute('href','/admin');await panel.click();await expect(page).toHaveURL(/\/admin$/);
 })
 test('signed-in customer panel opens own tickets',async({page})=>{
 await mockApi(page);await reviewedLegal(page);await program(page);await login(page,'cliente','/');const actions=page.locator('.topbar-actions');await expect(actions.getByRole('link',{name:/Entrar/})).toHaveCount(0);await expect(actions.getByRole('link',{name:/Meu painel/})).toHaveAttribute('href','/ingressos');
 })
 test('event owner creates named invitations with fixed or percentage commissions',async({page,context})=>{
 await context.grantPermissions(['clipboard-read','clipboard-write']);await mockApi(page,{role:'admin',owner:true});await reviewedLegal(page);await program(page);const calls=[],members=[];await page.route('https://*.supabase.co/rest/v1/rpc/event_sales_promoters_api',async route=>{const body=route.request().postDataJSON();calls.push(body);let data=members;if(body.action==='create'){members.push({id:randomUUID(),event_id:eventId,invited_name:body.payload.name,commission_mode:body.payload.mode,commission_value:body.payload.value,active:true,registered:false,invite_secret:'90000000-0000-4000-8000-000000000001',commission_cents:0,tickets:0,sales_cents:0,orders:[]});data={invite:members.at(-1).invite_secret}}await route.fulfill({contentType:'application/json',body:JSON.stringify(data)})});await login(page,'admin','/admin/evento/'+eventId+'/event_promoters');await page.getByRole('button',{name:'Somente essenciais'}).click();await expect(page.getByRole('heading',{name:'Promotores deste evento'})).toBeVisible();await page.getByLabel('Nome do promotor',{exact:true}).fill('Bruno');await page.getByLabel('Tipo de comissão').selectOption('fixed');await page.getByLabel('Comissão por ingresso (R$)',{exact:true}).fill('8.50');await page.getByRole('button',{name:'Gerar convite do promotor'}).click();await expect(page.getByLabel('Convite para cadastrar o promotor')).toHaveValue(/convite-divulgador/);expect(calls.find(c=>c.action==='create').payload).toMatchObject({eventId,name:'Bruno',mode:'fixed',value:850});await page.getByLabel('Nome do promotor',{exact:true}).fill('Maria');await page.getByLabel('Tipo de comissão').selectOption('percent');await page.getByLabel('Comissão (%)',{exact:true}).fill('7.5');await page.getByRole('button',{name:'Gerar convite do promotor'}).click();await expect(page.locator('.event-sales-person')).toHaveCount(2);expect(calls.filter(c=>c.action==='create')[1].payload).toMatchObject({mode:'percent',value:750});expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true)
 })
 test('event promoter accepts invitation and gets an individual event sales link',async({page,context})=>{
 await context.grantPermissions(['clipboard-read','clipboard-write']);await mockApi(page);await reviewedLegal(page);await program(page);let joined=false;const secret='90000000-0000-4000-8000-000000000001',referral='90000000-0000-4000-8000-000000000002';await page.route('https://*.supabase.co/rest/v1/rpc/event_sales_invite_info',route=>route.fulfill({contentType:'application/json',body:JSON.stringify({name:'Bruno',eventTitle:'Festa A',eventId,mode:'percent',value:1000,available:true})}));await page.route('https://*.supabase.co/rest/v1/rpc/event_sales_promoters_api',async route=>{const body=route.request().postDataJSON();if(body.action==='join'){expect(body.payload).toEqual({secret,accepted:true});joined=true}await route.fulfill({contentType:'application/json',body:JSON.stringify(body.action==='join'?{ok:true}:joined?[{id:'member',event_id:eventId,event_slug:'reveillon-exclusive-2027',event_title:'Festa A',commission_mode:'percent',commission_value:1000,active:true,referral_secret:referral,tickets:0,sales_cents:0,commission_cents:0,orders:[]}]:[])})});await page.goto('/convite-divulgador/'+secret);await page.getByRole('button',{name:'Somente essenciais'}).click();await expect(page.getByRole('link',{name:'Criar minha conta'})).toHaveAttribute('href',/returnTo=%2Fconvite-divulgador/);await login(page,'cliente','/convite-divulgador/'+secret);const accept=page.getByRole('button',{name:'Aceitar convite e gerar meu link'});await expect(accept).toBeDisabled();await page.getByRole('checkbox',{name:/Li e aceito as condições/}).check();await accept.click();await expect(page.getByLabel('Link de divulgação')).toHaveValue(new RegExp('ep='+referral));await page.getByRole('button',{name:'Copiar link',exact:true}).click();const url=await page.evaluate(()=>navigator.clipboard.readText());await page.goto(url);await page.locator('.ticket-option').first().click();await page.getByRole('button',{name:/Continuar para checkout/}).click();await expect(page).toHaveURL(new RegExp('ep='+referral));expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true)
 })
 test('payment deadline warns once, expires without extending, and closes after confirmation',async({page})=>{
 await page.clock.install();await mockApi(page);await reviewedLegal(page);await program(page);await login(page,'cliente','/promotores');let status='pending';const deadline=new Date(Date.now()+121000).toISOString();await page.route('https://*.supabase.co/rest/v1/orders*',route=>route.fulfill({contentType:'application/json',body:JSON.stringify({id:userId,total_cents:5500,status:'pending',expires_at:deadline})}));await page.route('https://*.supabase.co/functions/v1/payments',route=>route.fulfill({contentType:'application/json',body:JSON.stringify({status,expiresAt:deadline,qrCode:status==='pending'?'synthetic-pix':''})}));await page.goto('/tests/fixtures/payment17.html?popup=1');await expect(page.locator('.reservation-clock')).toContainText('Tempo para concluir');await expect(page.getByRole('dialog',{name:'Seu tempo de compra está acabando'})).not.toBeVisible();await page.clock.fastForward(2000);const warning=page.getByRole('dialog',{name:'Seu tempo de compra está acabando'});await expect(warning).toBeVisible();await warning.getByRole('button',{name:'Continuar meu pagamento'}).click();await expect(warning).not.toBeVisible();await page.clock.fastForward(5000);await expect(warning).not.toBeVisible();await page.clock.fastForward(120000);const expired=page.getByRole('dialog',{name:'O prazo da sua reserva terminou'});await expect(expired).toBeVisible();await expect(expired.getByText(/Não pague o código vencido/)).toBeVisible();await expect(page.locator('.inline-pix')).toHaveCount(0);await expect(expired.getByRole('link',{name:'Conferir meus pedidos'})).toHaveAttribute('href','/ingressos');expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);status='approved';await expired.getByRole('button',{name:'Já paguei — verificar pagamento'}).click();await expect(page.locator('html')).toHaveAttribute('data-confirmed','true');await expect(expired).not.toBeVisible()
 })
 test('venue map expands and sector names and benefits are editable',async({page})=>{
 const mapUrl='https://maps.example.test/venue.png';await page.route(mapUrl,route=>route.fulfill({contentType:'image/png',body:Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a0u8AAAAASUVORK5CYII=','base64')}));const api=await mockApi(page,{role:'admin',owner:true,eventWhatsapp:'45999991234',eventDetails:{venueMapImage:mapUrl,venueMapDescription:'VIP ao lado do palco'},ticketDetails:{name:'Camarote Ouro',sector:'VIP Norte',details:{description:'Acesso ao setor VIP'}}});await reviewedLegal(page);await program(page);await page.goto('/evento/reveillon-exclusive-2027');await page.getByRole('button',{name:'Somente essenciais'}).click();const map=page.locator('.venue-map-public');await expect(map).not.toHaveAttribute('open','');await map.locator('summary').click();await expect(page.getByRole('img',{name:'VIP ao lado do palco'})).toBeVisible();await expect(page.getByRole('link',{name:'Ampliar mapa do evento em nova aba'})).toHaveAttribute('href',mapUrl);await expect(page.getByRole('heading',{name:'Camarote Ouro'})).toBeVisible();await expect(page.getByText('Setor: VIP Norte',{exact:true})).toBeVisible();await map.locator('summary').click();await expect(page.getByRole('img',{name:'VIP ao lado do palco'})).not.toBeVisible();
 await login(page,'admin','/admin?tab=events');await page.getByRole('button',{name:'Editar',exact:true}).click();await page.locator('.venue-map-editor summary').click();await expect(page.locator('.venue-map-editor').getByLabel('Ou cole o link da imagem')).toHaveValue(mapUrl);await page.getByLabel('Descrição do mapa',{exact:true}).fill('Camarotes ao lado do palco e entrada acessível sinalizada');const ticket=page.getByRole('article',{name:'Ingresso 1',exact:true});await ticket.getByLabel('Nome do ingresso',{exact:true}).fill('Camarote 01');await ticket.getByLabel('Setor',{exact:true}).fill('Camarotes');await ticket.getByLabel('O que este ingresso inclui').fill('Acesso ao camarote. Não inclui bebidas.');await page.getByRole('button',{name:'Salvar',exact:true}).click();await expect(page.getByRole('heading',{name:'Informações principais'})).toHaveCount(0);const saved=api.calls.find(c=>c.path==='/rest/v1/rpc/save_event').body.payload;expect(saved.venueMapImage).toBe(mapUrl);expect(saved.venueMapDescription).toContain('entrada acessível');expect(saved.ticketTypes[0]).toMatchObject({name:'Camarote 01',sector:'Camarotes',description:'Acesso ao camarote. Não inclui bebidas.'});expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true)
 })
 test('public contact belongs to the event and missing editor fields are highlighted',async({page})=>{
 const api=await mockApi(page,{role:'admin',owner:true,eventWhatsapp:'(11) 98888-1234'});await reviewedLegal(page);await program(page);await page.goto('/');await page.getByRole('button',{name:'Somente essenciais'}).click();await expect(page.locator('a[href*="5545999580277"]')).toHaveCount(0);await page.goto('/evento/reveillon-exclusive-2027');await expect(page.getByRole('link',{name:'Falar com o organizador no WhatsApp'})).toHaveAttribute('href',/^https:\/\/wa.me\/5511988881234\?/);await expect(page.locator('a[href*="5545999580277"]')).toHaveCount(0);
 await login(page,'admin','/admin?tab=events');await expect(page.locator('.support-whatsapp')).toHaveAttribute('href',/5545999580277/);await page.getByRole('button',{name:/Novo evento/}).click();await page.getByRole('button',{name:'Salvar',exact:true}).click();await expect(page.getByLabel('Organizador',{exact:true})).toHaveAttribute('aria-invalid','true');await expect(page.getByLabel('Organizador',{exact:true})).toBeFocused();await page.getByLabel('Organizador',{exact:true}).selectOption(org);await page.getByRole('button',{name:'Salvar',exact:true}).click();await expect(page.locator('#event-title')).toHaveAttribute('aria-invalid','true');await expect(page.locator('#event-title')).toBeFocused();await page.locator('#event-title').fill('Evento de teste');await page.locator('#event-location').fill('Salão');await page.locator('#event-address').fill('Rua Central, 123');await page.locator('#event-city').fill('Pato Branco/PR');await page.getByRole('button',{name:'Salvar',exact:true}).click();await expect(page.locator('#event-whatsapp')).toHaveAttribute('aria-invalid','true');await expect(page.locator('#event-whatsapp')).toBeFocused();await expect(page.locator('#event-whatsapp').locator('..')).toHaveAttribute('data-error',/DDD e número/);
 await page.locator('#event-whatsapp').fill('(45) 99999-1234');await page.getByRole('button',{name:'Salvar',exact:true}).click();await expect(page.getByRole('heading',{name:'Informações principais'})).toHaveCount(0);expect(api.calls.find(c=>c.path==='/rest/v1/rpc/save_event').body.payload.whatsapp).toBe('5545999991234');expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true)
 })
 test('accounts separate visitors by category and prepare a signup link without creating an auth user',async({page,context})=>{
 await context.grantPermissions(['clipboard-read','clipboard-write']);const api=await mockApi(page,{role:'admin',owner:true,accountRows:[{id:'visitor',name:'Visitante',role:'cliente',active:true,email:null},{id:'buyer',name:'Ana Cliente',role:'cliente',active:true,email:'ana@example.test'},{id:'organizer',name:'Joao Organizador',role:'organizador',active:true,email:'joao@example.test'}]});await reviewedLegal(page);await program(page);await login(page,'admin','/admin?tab=team');await page.getByRole('button',{name:'Somente essenciais'}).click();const list=page.locator('.account-list');await expect(list.getByText('Visitante',{exact:true})).toHaveCount(0);await page.getByRole('group',{name:'Categorias de contas'}).getByRole('button',{name:/Visitantes/}).click();await expect(list.getByText('Visitante',{exact:true})).toBeVisible();await expect(list.getByText('Ana Cliente',{exact:true})).toHaveCount(0);await page.getByRole('group',{name:'Categorias de contas'}).getByRole('button',{name:/Organizadores/}).click();await expect(list.getByText('Joao Organizador',{exact:true})).toBeVisible();await page.getByRole('group',{name:'Categorias de contas'}).getByRole('button',{name:/Clientes/}).click();await page.getByLabel('Buscar contas nesta categoria').fill('joao');await expect(page.getByText('Nenhuma conta encontrada.')).toBeVisible();await page.getByLabel('Buscar contas nesta categoria').fill('ana');await expect(list.getByText('Ana Cliente',{exact:true})).toBeVisible();await page.getByLabel('Nome completo',{exact:true}).fill('Pessoa Convidada');await page.getByLabel('E-mail',{exact:true}).fill('convite@example.test');await page.getByLabel('Empresa / organizador',{exact:true}).fill('Eventos Teste');await page.getByRole('button',{name:'Preparar convite',exact:true}).click();await expect(page.getByText(/Convite preparado. Copie/)).toBeVisible();await page.getByRole('button',{name:'Copiar convite',exact:true}).click();const url=await page.evaluate(()=>navigator.clipboard.readText());expect(url).toContain('cadastro=1');expect(url).toContain('convite=80000000');expect(api.calls.some(c=>['/auth/v1/otp','/auth/v1/signup'].includes(c.path))).toBe(false);expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);await page.getByRole('button',{name:'Sair',exact:true}).click();await page.goto(url);await expect(page.getByText(/Você recebeu um convite. Use o mesmo e-mail/)).toBeVisible();await expect(page.getByRole('button',{name:'Criar conta',exact:true})).toBeDisabled();await expect(page.getByRole('checkbox',{name:/Li e concordo/})).toBeVisible();
 })
 test('enrollment captures complementary data and current consent',async({page})=>{
 await mockApi(page);await reviewedLegal(page);const s=await program(page);await login(page,'cliente','/promotores');await page.getByRole('button',{name:'Somente essenciais'}).click();
 await page.getByRole('button',{name:'Quero ser promotor →',exact:true}).click();await expect(page.getByRole('dialog')).toBeVisible();await expect(page.getByRole('link',{name:/Criar conta como promotor/})).toBeVisible();await expect(page.getByRole('link',{name:/Entrar no meu painel de promotor/})).toBeVisible();await page.getByRole('link',{name:/Cadastrar minha conta como promotor/}).click();await expect(page.getByRole('dialog')).not.toBeVisible();await expect(page.getByRole('heading',{name:'Complete seu cadastro.'})).toBeVisible();await expect(page.getByRole('region',{name:'Texto integral dos termos do programa'})).toBeVisible();await expect(page.getByRole('heading',{name:'Configurar comissões'})).toHaveCount(0);const submit=page.getByRole('button',{name:'Solicitar aprovação'});await expect(submit).toBeDisabled();await page.getByLabel('Nome artístico / nome do promotor').fill('DJ Aurora');await page.getByLabel('Telefone com DDD',{exact:true}).fill('45999999999');await page.getByLabel('Chave Pix',{exact:true}).fill('dj@example.test');await page.getByLabel('Nome do titular Pix').fill('DJ Aurora');await page.getByRole('checkbox',{name:/Li e aceito os/}).check();await submit.click();await expect(page.getByText('Cadastro enviado para aprovação.')).toBeVisible();await expect(page).toHaveURL(/\/promotores$/);await expect(page.getByRole('heading',{name:'Meu painel de promotor.',exact:true})).toBeVisible();await expect(page.getByRole('heading',{name:'Cadastro concluído!',exact:true})).toBeVisible();await expect(page.getByRole('button',{name:'Copiar meu link',exact:true})).toHaveCount(0);const call=s.calls.find(c=>c.method==='promoter_apply');expect(call.args.claims[0].slug).toBe('promotores');expect(call.args.pix_key).toBe('dj@example.test');expect(call.args.rate_version).toBe(rate);
 expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true)
 })
 test('DJ dashboard copies and shares private link without financial admin controls',async({page,context})=>{
 await context.grantPermissions(['clipboard-read','clipboard-write']);await mockApi(page);await reviewedLegal(page);await program(page,{profile:djProfile});await page.goto('/promotores');await page.getByRole('button',{name:'Somente essenciais'}).click();await login(page,'cliente','/promotores');await expect(page.getByRole('dialog',{name:'Copie seu link de promotor e comece a indicar!'})).toBeVisible();await page.getByRole('button',{name:'Copiar meu link',exact:true}).click();await expect(page.getByText('Pronto! Agora você pode compartilhar seu link.')).toBeVisible();await page.getByRole('button',{name:'Ir para meu painel',exact:true}).click();await expect(page.getByRole('dialog',{name:'Copie seu link de promotor e comece a indicar!'})).not.toBeVisible();await page.reload();await expect(page.getByRole('dialog',{name:'Copie seu link de promotor e comece a indicar!'})).not.toBeVisible();await expect(page.getByText('Organizador Indicado',{exact:true})).toBeVisible();await expect(page.getByText('16º evento elegível • 4%')).toBeVisible();await page.getByRole('button',{name:'Copiar link'}).click();await expect(page.getByText('Link copiado.')).toBeVisible();expect(await page.evaluate(()=>navigator.clipboard.readText())).toContain('/indicacao/'+token);await page.evaluate(()=>{Object.defineProperty(navigator,'share',{configurable:true,value:async data=>{window.__shared=data.url}})});await page.getByRole('button',{name:'Compartilhar',exact:true}).click();expect(await page.evaluate(()=>window.__shared)).toContain('/indicacao/'+token);await expect(page.getByText('Registrar Pix já realizado')).toHaveCount(0);
 expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);await page.screenshot({path:'docs/promotores/painel-dj-'+viewport.name+'.png',fullPage:true})
 })
 test('referral signup sends immutable capture token and approved legal versions',async({page})=>{
 const api=await mockApi(page);await reviewedLegal(page);await program(page);await page.goto('/indicacao/'+token);await page.getByRole('button',{name:'Somente essenciais'}).click();await page.getByLabel('Nome completo',{exact:true}).fill('Organizador Novo');await page.getByLabel('E-mail',{exact:true}).fill('novo@example.test');await page.getByLabel('CPF',{exact:true}).fill('52998224725');await page.getByLabel('Telefone com DDD').fill('45999999999');await page.getByLabel('Data de nascimento').fill('1990-01-01');await page.getByLabel('Senha',{exact:true}).fill('Synthetic-Password-123');const button=page.getByRole('button',{name:'Criar conta pela indicação'});await expect(button).toBeDisabled();await page.getByRole('checkbox',{name:/Li e aceito os/}).check();await button.click();await expect(page.getByRole('heading',{name:'Confira seu e-mail'})).toBeVisible();const call=api.calls.find(c=>c.path==='/auth/v1/signup');expect(call.body.data.promoterReferral).toBe(token);expect(call.body.data.legalAcceptances.map(c=>c.slug)).toEqual(['termos','privacidade']);expect(call.body.data.marketing).toBe(false);
 expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true)
 })
 test('owner panel reviews promoters and records only a manual payment request',async({page})=>{
 await mockApi(page,{role:'admin',owner:true});await reviewedLegal(page);const s=await program(page,{profile:djProfile,owner:true});await login(page,'admin','/admin/promotores');await page.getByRole('button',{name:'Somente essenciais'}).click();const promoter=page.locator('details.promoter-person-accordion');await expect(promoter.getByText('R$ 4,00',{exact:true})).toBeVisible();await promoter.locator(':scope > summary').click();await expect(promoter.getByText('Eventos e comissões',{exact:true})).toBeVisible();await promoter.getByRole('button',{name:'Gerenciar',exact:true}).click();const review=page.getByRole('form',{name:'Decisão de aprovação'});await review.getByLabel('Justificativa').fill('Dados e titularidade conferidos no teste');await review.getByRole('button',{name:'Registrar decisão'}).click();await expect(page.getByText('Decisão registrada no histórico.')).toBeVisible();
 const config=page.locator('details.promoter-accordion').filter({has:page.getByRole('heading',{name:'Configurar comissões',exact:true})});await expect(config).not.toHaveAttribute('open','');await config.locator(':scope > summary').click();await expect(config.getByLabel('Primeiros 15 eventos (%)')).toBeVisible();await config.locator(':scope > summary').click();await expect(config.getByLabel('Primeiros 15 eventos (%)')).not.toBeVisible();await page.locator('details.promoter-accordion').filter({has:page.getByRole('heading',{name:'Registrar Pix já realizado',exact:true})}).locator(':scope > summary').click();const form=page.getByRole('form',{name:'Registro de comprovante Pix'});await form.getByLabel('Valor efetivamente pago (R$)').fill('1,00');await form.getByLabel('Identificador único do comprovante Pix').fill('PIX-TEST-001');await form.getByLabel('Data e hora do Pix realizado').fill('2026-10-09T12:00');await form.getByLabel('Observação / conferência do pagamento').fill('Comprovante sintético sem transferência real');const submit=form.getByRole('button',{name:'Registrar comprovante de pagamento'});await expect(submit).toBeDisabled();await form.getByRole('checkbox').check();await submit.click();await expect(page.getByText(/Pagamento manual registrado; nenhuma transferência/)).toBeVisible();const call=s.calls.find(c=>c.method==='promoter_record_payment');expect(call.args.amount_cents).toBe(100);expect(call.args.target).toBe(userId);expect(call.args.request_id).toMatch(/^[0-9a-f-]{36}$/);
 expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);await page.screenshot({path:'docs/promotores/painel-admin-'+viewport.name+'.png',fullPage:true})
 })
 test('non-owner admin cannot access promoter management',async({page})=>{await mockApi(page,{role:'admin'});await reviewedLegal(page);const s=await program(page);await login(page,'admin','/admin/promotores');await expect(page.getByRole('heading',{name:'Acesso restrito'})).toBeVisible();expect(s.calls.some(c=>['promoter_review','promoter_set_rates','promoter_record_payment'].includes(c.method))).toBe(false);await expect(page.getByText('Registrar Pix já realizado')).toHaveCount(0)})
 test('disabled program and invalid link never submit applications or signup',async({page})=>{const api=await mockApi(page);await reviewedLegal(page);const s=await program(page,{enabled:false});await page.goto('/indicacao/'+token);await expect(page.getByRole('heading',{name:'Link indisponível'})).toBeVisible();await login(page,'cliente','/promotores?participar=1');await expect(page.getByText(/O programa está desativado/)).toBeVisible();await expect(page.getByRole('button',{name:'Solicitar aprovação'})).toBeDisabled();expect(s.calls.some(c=>c.method==='promoter_apply')).toBe(false);expect(api.calls.some(c=>c.path==='/auth/v1/signup')).toBe(false)})
 })
}

test('event organizer copies the active promoter sales link and sees the confirmed commission',async({page,context})=>{
 await context.grantPermissions(['clipboard-read','clipboard-write'])
 await mockApi(page,{role:'admin',owner:true})
 await reviewedLegal(page)
 const referral='90000000-0000-4000-8000-000000000011'
 const row={
  id:'active-promoter',event_id:eventId,event_slug:'reveillon-exclusive-2027',
  invited_name:'Bruno',commission_mode:'percent',commission_value:1000,
  active:true,registered:true,referral_secret:referral,tickets:2,sales_cents:9000,commission_cents:900,orders:[],
 }
 const rows=[
  row,
  {...row,id:'inactive-promoter',invited_name:'Maria',active:false},
  {...row,id:'pending-promoter',invited_name:'Joana',registered:false,invite_secret:'90000000-0000-4000-8000-000000000012'},
 ]
 await page.route('https://*.supabase.co/rest/v1/rpc/event_sales_promoters_api',route=>{
  expect(route.request().postDataJSON()).toEqual({action:'list',payload:{eventId}})
  return route.fulfill({json:rows})
 })
 await login(page,'admin','/admin/evento/'+eventId+'/event_promoters')
 await page.getByRole('button',{name:'Somente essenciais'}).click()
 const promoter=page.locator('.event-sales-person').filter({hasText:'Bruno'})
 await promoter.locator('summary').first().click()
 const commission=promoter.locator('.event-sales-figures span').filter({hasText:'Comissão apurada'})
 await expect(commission).toContainText(/R\$\s*9,00/)
 await promoter.getByRole('button',{name:'Copiar link de vendas'}).click()
 const copied=new URL(await page.evaluate(()=>navigator.clipboard.readText()))
 expect(copied.pathname).toBe('/evento/reveillon-exclusive-2027')
 expect(copied.searchParams.get('ep')).toBe(referral)
 expect(copied.hash).toBe('#ingressos')

 const inactive=page.locator('.event-sales-person').filter({hasText:'Maria'})
 await inactive.locator('summary').first().click()
 await expect(inactive.getByRole('button',{name:'Copiar link de vendas'})).toHaveCount(0)
 const pending=page.locator('.event-sales-person').filter({hasText:'Joana'})
 await pending.locator('summary').first().click()
 await expect(pending.getByLabel('Convite para cadastro')).toHaveValue(/convite-divulgador/)
 await expect(pending.getByRole('button',{name:'Copiar link de vendas'})).toHaveCount(0)
})

test('paid VIP checkout preserves only a valid event promoter referral',async({page})=>{
 const listId='90000000-0000-4000-8000-000000000021'
 const referral='90000000-0000-4000-8000-000000000022'
 await mockApi(page,{price:1500,eventDetails:{vipLists:[{id:listId,name:'VIP com reserva',audience:'todos',price:15,ticketTypeId:batch}]}})
 await page.goto('/evento/reveillon-exclusive-2027?ep='+referral+'#ingressos')
 await page.getByRole('button',{name:'Somente essenciais'}).click()
 const paidLink=page.getByRole('link',{name:'Participar e pagar'})
 await paidLink.click()
 await expect(page).toHaveURL(url=>url.pathname==='/checkout'&&url.searchParams.get('ep')===referral&&url.searchParams.get('vip')===listId)

 await page.goto('/evento/reveillon-exclusive-2027?ep='+ '-'.repeat(36))
 await expect(paidLink).toHaveAttribute('href',`/checkout?event=${eventId}&ticket=${batch}&q=1&vip=${listId}`)
})

test('central promoter card shares each referral link and refreshes confirmed team progress',async({page,context})=>{
 await page.setViewportSize({width:390,height:860})
 await context.grantPermissions(['clipboard-read','clipboard-write'])
 await mockApi(page,{role:'admin',owner:true})
 await reviewedLegal(page)
 await program(page,{profile:djProfile,owner:true})
 const referral='90000000-0000-4000-8000-000000000031'
 const networkToken='90000000-0000-4000-8000-000000000032'
 const member={id:'direct-promoter',name:'Maria',level:1,tickets:6,rate_bps:0,next_units:7,bonus_cents:0,monthly_accepted:true}
 const terms={first:[{units:0,rateBps:0},{units:7,rateBps:100},{units:14,rateBps:200},{units:35,rateBps:500}],second:[{units:0,rateBps:0},{units:10,rateBps:100},{units:50,rateBps:500}]}
 const row={id:'event-seller',event_id:eventId,event_slug:'reveillon-exclusive-2027',event_title:'Festa da Virada',invited_name:'DJ Aurora',active:true,registered:true,event_published:true,
  referral_secret:referral,network_token:networkToken,tickets:2,sales_cents:9000,commission_cents:900,orders:[],
  monthly_terms:terms,monthly_agreement:{accepted:true,terms},monthly_commissions:{month:'2026-12'},monthly_network_accepted:true,
  network_members:[member,{id:'indirect-promoter',parent_id:member.id,name:'Pedro',level:2,tickets:9,rate_bps:0,next_units:10,bonus_cents:0,monthly_accepted:true}]}
 let reads=0
 await page.route('https://*.supabase.co/rest/v1/rpc/event_sales_promoters_api',route=>{
  expect(route.request().postDataJSON()).toEqual({action:'by_promoter',payload:{userId}})
  reads++
  return route.fulfill({json:[row]})
 })
 await login(page,'admin','/admin/promotores')
 await page.getByRole('button',{name:'Somente essenciais'}).click()
 const promoter=page.locator('.promoter-person-accordion').filter({hasText:'DJ Aurora'})
 await expect(promoter).toBeVisible()
 expect(reads).toBe(0)
 await promoter.locator(':scope > summary').click()
 const sales=promoter.getByRole('region',{name:'Vendas atribuídas ao promotor'})
 await expect(sales.getByText(/Comissão total apurada em vendas confirmadas/)).toContainText(/R\$\s*9,00/)
 await sales.getByRole('button',{name:'Copiar link de vendas'}).click()
 const copied=new URL(await page.evaluate(()=>navigator.clipboard.readText()))
 expect(copied.pathname).toBe('/evento/reveillon-exclusive-2027')
 expect(copied.searchParams.get('ep')).toBe(referral)
 expect(copied.hash).toBe('#ingressos')
 const recruiting=sales.getByRole('region',{name:/Link de indicação de novos promotores/})
 await expect(sales.locator('.event-sales-link + .event-sales-admin-referral')).toBeVisible()
 const referralPath=`/indicacao-promotor/${networkToken}`
 await expect(recruiting.getByRole('textbox',{name:'Link de indicação de novos promotores',exact:true})).toHaveValue(new RegExp(referralPath+'$'))
 await recruiting.getByRole('button',{name:'Copiar link de indicação'}).click()
 expect(new URL(await page.evaluate(()=>navigator.clipboard.readText())).pathname).toBe(referralPath)
 const share=new URL(await recruiting.getByRole('link',{name:'Compartilhar no WhatsApp',exact:true}).getAttribute('href'))
 expect(share.hostname).toBe('wa.me')
 expect(share.searchParams.get('text')).toContain(referralPath)
 expect(share.searchParams.get('text')).toContain('DJ Aurora')
 const progress=recruiting.getByRole('region',{name:/Ganhe até 5% sobre as vendas da sua equipe/i})
 const direct=progress.getByRole('progressbar',{name:'Bônus de Maria'})
 await expect(direct).toHaveAttribute('value','0')
 await expect(direct).toHaveAttribute('max','500')
 await expect(progress.getByText('Falta 1 unidade para chegar a 1%.',{exact:true})).toHaveCount(2)
 await expect(progress.getByRole('progressbar',{name:'Bônus de Pedro'})).toHaveAttribute('value','0')
 row.commission_cents=1350
 Object.assign(member,{tickets:7,rate_bps:100,next_units:14,bonus_cents:300})
 await sales.getByRole('button',{name:'Atualizar vendas'}).click()
 await expect(sales.getByText(/Comissão total apurada em vendas confirmadas/)).toContainText(/R\$\s*13,50/)
 await expect(direct).toHaveAttribute('value','100')
 await expect(direct).toHaveAttribute('aria-valuetext','1% de 5%')
 await expect(progress.getByText(/Faltam 7 unidades para chegar a 2%/)).toBeVisible()
 await expect(progress.getByText(/1% de bônus/)).toBeVisible()
 Object.assign(member,{tickets:35,rate_bps:500,next_units:null,bonus_cents:1500})
 await sales.getByRole('button',{name:'Atualizar vendas'}).click()
 await expect(direct).toHaveAttribute('value','500')
 await expect(progress.getByText('Faixa máxima de 5% atingida.')).toBeVisible()
 row.monthly_network_accepted=false
 await sales.getByRole('button',{name:'Atualizar vendas'}).click()
 await expect(recruiting.getByText(/após o aceite das condições mensais/)).toBeVisible()
 await expect(recruiting.getByRole('progressbar')).toHaveCount(0)
 await sales.getByLabel('Configurar promotor em um evento').selectOption(eventId)
 await expect(sales.getByRole('link',{name:'Abrir promotores do evento'})).toHaveAttribute('href',`/admin/evento/${eventId}/event_promoters`)
 expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true)
})

test('promoter personal dashboard picks the event, copies its sales link and refreshes confirmed earnings',async({page,context})=>{
 await context.grantPermissions(['clipboard-read','clipboard-write'])
 await page.clock.install()
 await page.addInitScript(id=>sessionStorage.setItem('promoter-welcome:'+id,'seen'),userId)
 await mockApi(page,{price:10000,eventDetails:{visualExperience:{enabled:true,intro:true,logo:'/favicon.svg'}}})
 await reviewedLegal(page)
 await program(page,{profile:djProfile})
 const secondId='30000000-0000-4000-8000-000000000002'
 const referral='90000000-0000-4000-8000-000000000041'
 const standard={active:true,event_published:true,registered:true,commission_mode:'percent',commission_value:1000,tickets:0,sales_cents:0,commission_cents:0,orders:[]}
 const first={...standard,id:'first-membership',event_id:eventId,event_title:'Réveillon de teste',event_slug:'reveillon-exclusive-2027',referral_secret:referral}
 const second={...standard,id:'second-membership',event_id:secondId,event_title:'Festa de teste',event_slug:'segunda-festa',referral_secret:'90000000-0000-4000-8000-000000000042'}
 await page.route('https://*.supabase.co/rest/v1/rpc/event_sales_promoters_api',route=>{
  expect(route.request().postDataJSON()).toEqual({action:'mine',payload:{}})
  return route.fulfill({json:[first,second]})
 })
 await login(page,'cliente','/promotores?event=segunda-festa')
 await page.getByRole('button',{name:'Somente essenciais'}).click()
 const sales=page.getByRole('region',{name:'Vendas de ingressos por evento'})
 const selector=sales.getByLabel('Selecione o evento')
 await expect(selector).toHaveValue(secondId)
 await expect(sales.getByLabel('Link de venda de ingressos')).toHaveValue(/\/evento\/segunda-festa\?ep=/)
 await selector.selectOption(eventId)
 await sales.getByRole('button',{name:'Copiar link de vendas'}).click()
 const link=new URL(await page.evaluate(()=>navigator.clipboard.readText()))
 expect(link.pathname).toBe('/evento/reveillon-exclusive-2027')
 expect(link.searchParams.get('ep')).toBe(referral)
 expect(link.hash).toBe('#ingressos')

 Object.assign(first,{tickets:2,sales_cents:20000,commission_cents:2000})
 await page.clock.fastForward(60_100)
 await expect(sales.locator('.event-sales-figures span').filter({hasText:'Comissão apurada'})).toContainText(/R\$\s*20,00/)
 await expect(selector).toHaveValue(eventId)

 await page.goto(link.href)
 await expect(page.locator('.ticket-option').first()).toBeInViewport()
 await expect(page.locator('.ix-cinematic-intro')).toHaveCount(0)
 await page.locator('.ticket-option').first().click()
 await page.getByRole('button',{name:/Continuar para checkout/}).click()
 await expect(page).toHaveURL(url=>url.pathname==='/checkout'&&url.searchParams.get('ep')===referral)
})

test('event-only promoter sees the linked event automatically with past earnings and no inactive sales link',async({page})=>{
 await mockApi(page)
 await reviewedLegal(page)
 await program(page)
 await page.route('https://*.supabase.co/rest/v1/rpc/event_sales_promoters_api',route=>route.fulfill({json:[{
  id:'inactive-membership',event_id:eventId,event_title:'Evento de teste',event_slug:'reveillon-exclusive-2027',active:false,
  commission_mode:'fixed',commission_value:800,tickets:1,sales_cents:9000,commission_cents:800,orders:[],
 }]}))
 await login(page,'cliente','/promotores?event=evento-de-outra-conta')
 await page.getByRole('button',{name:'Somente essenciais'}).click()
 const sales=page.getByRole('region',{name:'Vendas de ingressos por evento'})
 await expect(sales.getByLabel('Selecione o evento')).toHaveValue(eventId)
 await expect(sales.getByText(/Link indisponível/)).toBeVisible()
 await expect(sales.getByRole('button',{name:'Copiar link de vendas'})).toHaveCount(0)
 await expect(sales.locator('.event-sales-figures span').filter({hasText:'Comissão apurada'})).toContainText(/R\$\s*8,00/)
})

test('organizer adds custom progressive commission tiers with no preset values',async({page})=>{
 await mockApi(page,{role:'admin',owner:true})
 await reviewedLegal(page)
 await program(page)
 const calls=[]
 const invite='90000000-0000-4000-8000-000000000051'
 await page.route('https://*.supabase.co/rest/v1/rpc/event_sales_promoters_api',route=>{
  const request=route.request().postDataJSON()
  if(request.action==='list')return route.fulfill({json:[]})
  calls.push(request)
  return route.fulfill({json:{invite}})
 })
 await login(page,'admin','/admin/evento/'+eventId+'/event_promoters')
 await page.getByRole('button',{name:'Somente essenciais'}).click()
 const add=page.getByRole('button',{name:'+ Adicionar faixa',exact:true})
 await expect(page.getByRole('group',{name:'Faixa 1',exact:true})).toHaveCount(0)
 await page.getByLabel('Nome do promotor',{exact:true}).fill('Bruno')
 await page.getByLabel('Comissão (%)',{exact:true}).fill('7,5')
 for(const [index,units,rate] of [[1,'10','12,5'],[2,'20','20'],[3,'200','45']]){
  await add.click()
  const tier=page.getByRole('group',{name:`Faixa ${index}`,exact:true})
  await expect(tier.getByLabel('A partir de (unidades)')).toHaveValue('')
  await expect(tier.getByLabel('Comissão da faixa (%)')).toHaveValue('')
  await tier.getByLabel('A partir de (unidades)').fill(units)
  await tier.getByLabel('Comissão da faixa (%)').fill(rate)
 }
 const second=page.getByRole('group',{name:'Faixa 2',exact:true})
 await second.getByLabel('Comissão da faixa (%)').fill('10')
 const submit=page.getByRole('button',{name:'Gerar convite do promotor'})
 await submit.click()
 await expect(page.getByRole('alert').filter({hasText:/porcentagem da faixa 2/})).toBeVisible()
 expect(calls).toHaveLength(0)
 await second.getByLabel('Comissão da faixa (%)').fill('20')
 await add.click()
 await page.getByRole('button',{name:'Remover faixa 4'}).click()
 await submit.click()
 await expect(page.getByLabel('Convite para cadastrar o promotor')).toHaveValue(new RegExp(`/convite-divulgador/${invite}$`))
 expect(calls).toEqual([{action:'create_tiered',payload:{eventId,name:'Bruno',mode:'percent',value:750,tiers:[{units:10,rateBps:1250},{units:20,rateBps:2000},{units:200,rateBps:4500}]}}])
})

test('organizer edits existing commission tiers and keeps the active rate until acceptance',async({page})=>{
 await mockApi(page,{role:'admin',owner:true})
 await reviewedLegal(page)
 await program(page)
 const id='90000000-0000-4000-8000-000000000081'
 const tierRevision='90000000-0000-4000-8000-000000000082'
 const firstProposal='90000000-0000-4000-8000-000000000083'
 const secondProposal='90000000-0000-4000-8000-000000000084'
 const promoter={id,event_id:eventId,invited_name:'Manu',registered:true,active:true,commission_mode:'percent',commission_value:1000,
  commission_tiers:[{units:10,rateBps:1250}],tier_revision:tierRevision,tickets:15,sales_cents:9000,commission_cents:1100,orders:[]}
 const calls=[]
 await page.route('https://*.supabase.co/rest/v1/rpc/event_sales_promoters_api',route=>{
  const request=route.request().postDataJSON()
  if(request.action==='list')return route.fulfill({json:[promoter]})
  calls.push(request)
  if(request.action==='propose_tiers'){
   promoter.pending_tier_change={id:calls.length===1?firstProposal:secondProposal,tiers:request.payload.tiers}
  }
  if(request.action==='withdraw_tier_change')delete promoter.pending_tier_change
  return route.fulfill({json:{ok:true}})
 })

 await login(page,'admin','/admin/evento/'+eventId+'/event_promoters')
 await page.getByRole('button',{name:'Somente essenciais'}).click()
 const card=page.locator('.event-sales-person').filter({hasText:'Manu'})
 await card.locator('summary').first().click()
 await card.getByRole('button',{name:'Editar faixas',exact:true}).click()
 const editor=card.getByRole('form',{name:'Editar faixas de comissão'})
 const first=editor.getByRole('group',{name:'Faixa 1'})
 await expect(first.getByLabel('A partir de (unidades)')).toHaveValue('10')
 await expect(first.getByLabel('Comissão da faixa (%)')).toHaveValue('12,5')
 await first.getByLabel('A partir de (unidades)').fill('12')
 await first.getByLabel('Comissão da faixa (%)').fill('14,5')
 await editor.getByRole('button',{name:/Adicionar faixa/}).click()
 const second=editor.getByRole('group',{name:'Faixa 2'})
 await second.getByLabel('A partir de (unidades)').fill('30')
 await second.getByLabel('Comissão da faixa (%)').fill('20')
 await editor.getByRole('button',{name:'Enviar proposta'}).click()
 await expect(card.getByText('Alteração de faixas aguardando aceite')).toBeVisible()
 await expect(card.getByText(/Faixa atual 12,5%/)).toBeVisible()
 expect(calls[0]).toEqual({action:'propose_tiers',payload:{eventId,id,tiers:[{units:12,rateBps:1450},{units:30,rateBps:2000}],expectedRevision:tierRevision,expectedProposal:null}})

 await card.getByRole('button',{name:'Editar faixas',exact:true}).click()
 await expect(first.getByLabel('Comissão da faixa (%)')).toHaveValue('14,5')
 await editor.getByRole('button',{name:'Remover faixa 2'}).click()
 await editor.getByRole('button',{name:'Remover faixa 1'}).click()
 await editor.getByRole('button',{name:'Enviar proposta'}).click()
 await expect(card.getByText(/A proposta mantém apenas a comissão inicial/)).toBeVisible()
 expect(calls[1]).toEqual({action:'propose_tiers',payload:{eventId,id,tiers:[],expectedRevision:tierRevision,expectedProposal:firstProposal}})

 await card.getByRole('button',{name:'Retirar proposta'}).click()
 await expect(card.getByText('Proposta retirada.')).toBeVisible()
 await expect(card.getByText('Alteração de faixas aguardando aceite')).toHaveCount(0)
 expect(calls[2]).toEqual({action:'withdraw_tier_change',payload:{eventId,id,revisionId:secondProposal}})
})

test('organizer copies saved commission tiers and validates a destination draft before sending a proposal',async({page,context})=>{
 await context.grantPermissions(['clipboard-read','clipboard-write'])
 await mockApi(page,{role:'admin',owner:true})
 await reviewedLegal(page)
 await program(page)
 const savedTiers=[{units:10,rateBps:1250},{units:20,rateBps:2000},{units:200,rateBps:4500}]
 const saved={id:randomUUID(),event_id:eventId,invited_name:'Promotora de origem',registered:true,active:true,
  commission_mode:'percent',commission_value:750,commission_tiers:savedTiers,tickets:0,sales_cents:0,commission_cents:0,orders:[]}
 const revision=randomUUID()
 const destination={...saved,id:randomUUID(),invited_name:'Promotora de destino',commission_value:1000,
  commission_tiers:[{units:45,rateBps:1800}],tier_revision:revision}
 const calls=[]
 await page.route('https://*.supabase.co/rest/v1/rpc/event_sales_promoters_api',route=>{
  const request=route.request().postDataJSON()
  if(request.action==='list')return route.fulfill({json:[saved,destination]})
  calls.push(request)
  if(request.action==='propose_tiers'){
   destination.pending_tier_change={id:randomUUID(),tiers:request.payload.tiers}
  }
  return route.fulfill({json:{ok:true}})
 })
 await login(page,'admin','/admin/evento/'+eventId+'/event_promoters')
 await page.getByRole('button',{name:'Somente essenciais'}).click()
 const sourceCard=page.locator('.event-sales-person').filter({hasText:saved.invited_name})
 await sourceCard.locator('summary').first().click()
 await sourceCard.getByRole('button',{name:'Editar faixas',exact:true}).click()
 await sourceCard.getByRole('button',{name:'Copiar faixas',exact:true}).click()
 await expect(sourceCard.getByRole('status')).toHaveText('Todas as faixas foram copiadas.')
 const copied=await page.evaluate(()=>navigator.clipboard.readText())
 expect(copied.split(/\r?\n/)).toEqual(['10\t12,5%','20\t20%','200\t45%'])

 const destinationCard=page.locator('.event-sales-person').filter({hasText:destination.invited_name})
 await destinationCard.locator('summary').first().click()
 await destinationCard.getByRole('button',{name:'Editar faixas',exact:true}).click()
 const editor=destinationCard.getByRole('form',{name:'Editar faixas de comissão'})
 const first=editor.getByRole('group',{name:'Faixa 1',exact:true})
 await editor.getByRole('button',{name:'Colar faixas',exact:true}).click()
 const paste=editor.getByRole('textbox',{name:'Cole as faixas',exact:true})
 const apply=editor.getByRole('button',{name:'Aplicar faixas',exact:true})
 await paste.fill('10; 9%\n20; 20%')
 await apply.click()
 await expect(editor.getByRole('alert')).toHaveText(/porcentagem da faixa 1/)
 await expect(first.getByLabel('A partir de (unidades)')).toHaveValue('45')
 await expect(first.getByLabel('Comissão da faixa (%)')).toHaveValue('18')
 await expect(editor.getByRole('group',{name:/^Faixa \d+$/})).toHaveCount(1)
 expect(calls).toHaveLength(0)

 await paste.fill(copied)
 await apply.click()
 await expect(editor.getByRole('status')).toHaveText('Lista aplicada ao formulário. Confira os valores antes de salvar.')
 await expect(editor.getByRole('group',{name:/^Faixa \d+$/})).toHaveCount(3)
 await expect(editor.getByText('10%',{exact:true})).toBeVisible()
 for(const [index,units,rate] of [[1,'10','12,5'],[2,'20','20'],[3,'200','45']]){
  const tier=editor.getByRole('group',{name:`Faixa ${index}`,exact:true})
  await expect(tier.getByLabel('A partir de (unidades)')).toHaveValue(units)
  await expect(tier.getByLabel('Comissão da faixa (%)')).toHaveValue(rate)
 }
 expect(calls).toHaveLength(0)
 await editor.getByRole('button',{name:'Enviar proposta',exact:true}).click()
 await expect(destinationCard.getByText('Alteração de faixas aguardando aceite')).toBeVisible()
 expect(calls).toEqual([{action:'propose_tiers',payload:{
  eventId,id:destination.id,tiers:savedTiers,expectedRevision:revision,expectedProposal:null,
 }}])
})

test('event promoter reviews and accepts the exact progressive commission tiers',async({page})=>{
 await mockApi(page)
 await reviewedLegal(page)
 await program(page)
 const secret='90000000-0000-4000-8000-000000000061'
 const tiers=[{units:30,rateBps:1500},{units:50,rateBps:2000}]
 const acceptanceTerms={mode:'percent',value:1000,tiers,strategy:'progressive'}
 let accepted=false
 await page.route('https://*.supabase.co/rest/v1/rpc/event_sales_invite_info',route=>route.fulfill({json:{name:'Bruno',eventTitle:'Virada de teste',eventId,mode:'percent',value:1000,available:true,tiers,acceptanceTerms}}))
 await page.route('https://*.supabase.co/rest/v1/rpc/event_sales_promoters_api',route=>{
  const request=route.request().postDataJSON()
  if(request.action==='join'){
   expect(request.payload).toEqual({secret,accepted:true,acceptanceTerms})
   accepted=true
   return route.fulfill({json:{ok:true}})
  }
  return route.fulfill({json:accepted?[{id:'joined',event_id:eventId,event_title:'Virada de teste',event_slug:'reveillon-exclusive-2027',active:true,commission_mode:'percent',commission_value:1000,commission_tiers:tiers,tickets:0,sales_cents:0,commission_cents:0,orders:[]}]:[]})
 })

 await login(page,'cliente','/convite-divulgador/'+secret)
 await page.getByRole('button',{name:'Somente essenciais'}).click()
 await expect(page.getByText('15% a partir da 30ª unidade vendida',{exact:true})).toBeVisible()
 await expect(page.getByText('20% a partir da 50ª unidade vendida',{exact:true})).toBeVisible()
 const accept=page.getByRole('button',{name:'Aceitar convite e gerar meu link'})
 await expect(accept).toBeDisabled()
 await page.getByRole('checkbox',{name:/Li e aceito as condições/}).check()
 await accept.click()
 await expect(page.getByText('Você já está cadastrado neste evento. Seu painel aparece abaixo.')).toBeVisible()
 expect(accepted).toBe(true)
})

test('personal monthly team shows only each member’s viewer bonus and accepts displayed terms',async({page})=>{
 await page.setViewportSize({width:390,height:844})
 await mockApi(page)
 await reviewedLegal(page)
 await program(page)
 const memberId=randomUUID(), policyId=randomUUID(), directId=randomUUID()
 const salesToken=randomUUID(), networkToken=randomUUID()
 const terms={own:[{units:1,rateBps:1000},{units:50,rateBps:2500}],first:[{units:1,rateBps:100},{units:15,rateBps:500}],second:[{units:1,rateBps:50}],rewards:[{units:50,title:'Combo de Jack'}]}
 let accepted=false
 const months=[]
 await page.route('https://*.supabase.co/rest/v1/rpc/event_sales_promoters_api',route=>{
  const request=route.request().postDataJSON()
  if(request.action==='accept_monthly'){
   expect(request.payload).toEqual({id:memberId,policyId,terms,accepted:true})
   accepted=true
   return route.fulfill({json:{ok:true}})
  }
  expect(request.action).toBe('mine')
  const month=request.payload.month||'2026-11'
  months.push(month)
  return route.fulfill({json:[{
   id:memberId,event_id:eventId,event_title:'Virada de teste',event_slug:'reveillon-exclusive-2027',active:true,event_published:true,registered:true,
   commission_mode:'percent',commission_value:1000,tickets:100,sales_cents:999999,commission_cents:999999,
   orders:[{id:randomUUID(),createdAt:'2026-11-07T13:00:00Z',status:'approved',quantity:1,commissionCents:999999}],
   commission_tiers:[{units:5,rateBps:1500}],referral_secret:salesToken,network_token:networkToken,
   network_members:[
    {id:directId,parent_id:memberId,name:'Júlia Ramos',level:1,tickets:15,bonus_cents:480,rate_bps:500,commission_cents:999999,email:'private@example.test'},
    {id:randomUUID(),parent_id:directId,name:'César Lima',level:2,tickets:7,bonus_cents:122,rate_bps:50},
    {id:randomUUID(),parent_id:memberId,name:'Marina Dias',level:1,tickets:0,bonus_cents:0,rate_bps:100,next_units:15},
   ],
   network_levels:[{level:1,tickets:15,bonus_cents:480},{level:2,tickets:7,bonus_cents:122}],network_bonus_cents:602,
   monthly_terms:terms,monthly_agreement:{id:policyId,terms,accepted,effectiveFrom:'2026-11'},
   next_event_levels:[{units:50,bonusBps:200,levelName:'Diamante'}],next_event_progress_units:47,
   monthly_commissions:{month,tickets:44,sales_cents:110000,own_cents:11000,first_cents:480,second_cents:122,total_cents:11602,pending_cents:0,available_cents:11602,paid_cents:0,own_rate_bps:1000},
  }]})
 })

 await login(page,'cliente','/promotores')
 await page.getByRole('button',{name:'Somente essenciais'}).click()
 const sales=page.getByRole('region',{name:'Vendas de ingressos por evento'})
 const team=sales.getByRole('region',{name:'Meus licenciados'})
 await expect(team.getByText('novembro de 2026',{exact:true})).toBeVisible()
 await expect(team.getByText(/R\$\s*110,00/)).toBeVisible()
 await expect(team.getByText(/R\$\s*6,02/)).toBeVisible()
 await expect(sales.getByText(/R\$\s*9\.999,99|private@example\.test|Faixa atual/)).toHaveCount(0)
 await expect(team.getByRole('progressbar',{name:/Combo de Jack.*44 de 50/})).toHaveAttribute('value','44')
 await expect(team.getByText('Faltam 6 unidades')).toBeVisible()
 await expect(team.getByRole('progressbar',{name:/Diamante.*47 de 50/})).toHaveAttribute('value','47')
 const proposal=team.getByRole('form',{name:'Proposta de comissão mensal'})
 await proposal.getByText('Como funciona',{exact:true}).click()
 await expect(proposal.getByText('Até 35% somando as comissões.')).toBeVisible()
 const accept=proposal.getByRole('button',{name:'Aceitar condições mensais'})
 await expect(accept).toBeDisabled()
 await proposal.getByRole('checkbox').check()
 await accept.click()
 await expect(proposal).toHaveCount(0)
 expect(accepted).toBe(true)

 await expect(team.getByText('César Lima',{exact:true})).toBeHidden()
 await team.getByText('Indicações de Júlia Ramos',{exact:false}).click()
 await expect(team.getByText('César Lima',{exact:true})).toBeVisible()
 await team.getByRole('searchbox',{name:'Buscar promotor'}).fill('cesar')
 await expect(team.getByText('Júlia Ramos',{exact:true})).toBeVisible()
 await expect(team.getByText('César Lima',{exact:true})).toBeVisible()
 await expect(team.getByText('Marina Dias',{exact:true})).toHaveCount(0)

 const referral=sales.getByRole('region',{name:'Link para novos licenciados'})
 await referral.getByRole('button',{name:'Gerar link de indicação'}).click()
 const shareLinks=sales.getByRole('link',{name:'Compartilhar no WhatsApp',exact:true})
 await expect(shareLinks).toHaveCount(2)
 expect(new URL(await shareLinks.first().getAttribute('href')).searchParams.get('text')).toContain(`ep=${salesToken}`)
 expect(new URL(await shareLinks.last().getAttribute('href')).searchParams.get('text')).toContain(`/indicacao-promotor/${networkToken}`)

 await sales.getByLabel('Mês da apuração').fill('2026-10')
 await expect(team.getByText('outubro de 2026',{exact:true})).toBeVisible()
 expect(months).toContain('2026-10')
 expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true)
})

test('referred applicant signs in, requests participation and follows the approved private invitation',async({page})=>{
 await mockApi(page)
 await reviewedLegal(page)
 await program(page)
 const token='90000000-0000-4000-8000-000000000071'
 const invite='90000000-0000-4000-8000-000000000072'
 const destination=`/indicacao-promotor/${token}`
 let request={status:'none'}
 const submitted=[]
 await page.route('https://*.supabase.co/rest/v1/rpc/event_sales_network_info',route=>{
  expect(route.request().postDataJSON()).toEqual({token})
  return route.fulfill({json:{eventId,eventTitle:'Virada de teste',promoterName:'DJ Aurora',available:true}})
 })
 await page.route('https://*.supabase.co/rest/v1/rpc/event_sales_network_api',route=>{
  const payload=route.request().postDataJSON()
  if(payload.action==='request'){
   submitted.push(payload.payload)
   request={status:'pending'}
  }else expect(payload).toEqual({action:'status',payload:{token}})
  return route.fulfill({json:request})
 })
 await page.route('https://*.supabase.co/rest/v1/rpc/event_sales_invite_info',route=>{
  expect(route.request().postDataJSON()).toEqual({secret:invite})
  return route.fulfill({json:{name:'Marina da Silva',eventId,eventTitle:'Virada de teste',mode:'percent',value:1000,available:true}})
 })
 await page.route('https://*.supabase.co/rest/v1/rpc/event_sales_promoters_api',route=>route.fulfill({json:[]}))

 await page.goto(destination)
 await page.getByRole('button',{name:'Somente essenciais'}).click()
 await expect(page.getByText(/DJ Aurora indicou você/)).toBeVisible()
 const signup=await page.getByRole('link',{name:'Criar minha conta'}).getAttribute('href')
 const signupParams=new URL(signup,page.url()).searchParams
 expect(signupParams.get('returnTo')).toBe(destination)
 expect(signupParams.get('cadastro')).toBe('1')
 await page.addLocatorHandler(page.getByRole('button',{name:'Fechar boas-vindas',exact:true}),button=>button.click(),{times:1})
 await page.getByRole('link',{name:'Já tenho conta — entrar'}).click()
 await page.getByLabel('E-mail',{exact:true}).fill('cliente@example.test')
 await page.getByLabel('Senha',{exact:true}).fill('Synthetic-Test-123')
 await page.getByRole('button',{name:'Entrar',exact:true}).click()
 await expect(page).toHaveURL(url=>url.pathname===destination)
 await page.getByLabel('Seu nome como promotor').fill('Marina da Silva')
 await page.getByRole('button',{name:'Solicitar participação'}).click()
 await expect(page.getByText(/Solicitação enviada. Aguarde a aprovação/)).toBeVisible()
 expect(submitted).toEqual([{token,name:'Marina da Silva'}])
 await expect(page.getByRole('link',{name:'Ver convite e condições'})).toHaveCount(0)

 request={status:'approved',invite}
 await page.getByRole('button',{name:'Atualizar status'}).click()
 await page.getByRole('link',{name:'Ver convite e condições'}).click()
 await expect(page).toHaveURL(new RegExp(`/convite-divulgador/${invite}$`))
 await expect(page.getByRole('heading',{name:'Marina da Silva, divulgue Virada de teste'})).toBeVisible()
 await expect(page.getByRole('button',{name:'Aceitar convite e gerar meu link'})).toBeDisabled()
})

for(const customize of [false,true])test(`organizer approves a referred promoter with ${customize?'edited':'inherited'} commission tiers`,async({page})=>{
 await mockApi(page,{role:'admin',owner:true})
 await reviewedLegal(page)
 await program(page)
 const requestId=randomUUID()
 const calls=[]
 const commission={mode:'percent',value:1000,tiers:[{units:30,rateBps:1500},{units:50,rateBps:2000}]}
 let pending=[{id:requestId,name:'Maria',referrer_name:'João',inherited_commission:commission}]
 await page.route('https://*.supabase.co/rest/v1/rpc/event_sales_network_api',route=>{
  const request=route.request().postDataJSON()
  if(request.action==='list_requests')return route.fulfill({json:pending})
  calls.push(request)
  pending=[]
  return route.fulfill({json:{id:randomUUID(),invite:randomUUID()}})
 })
 await page.route('https://*.supabase.co/rest/v1/rpc/event_sales_promoters_api',route=>route.fulfill({json:[]}))
 await login(page,'admin','/admin/evento/'+eventId+'/event_promoters')
 await page.getByRole('button',{name:'Somente essenciais'}).click()
 await expect(page.getByRole('heading',{name:'Pedidos de promotores indicados'})).toBeVisible()
 await page.getByRole('button',{name:'Preparar convite'}).click()
 await expect(page.getByLabel('Nome do promotor')).toHaveValue('Maria')
 const baseRate=page.getByLabel('Comissão (%)',{exact:true})
 const tiers=page.getByLabel('Comissão da faixa (%)',{exact:true})
 await expect(baseRate).toHaveValue('10')
 await expect(page.getByLabel('A partir de (unidades)',{exact:true}).first()).toHaveValue('30')
 await expect(page.getByLabel('A partir de (unidades)',{exact:true}).last()).toHaveValue('50')
 await expect(tiers.first()).toHaveValue('15')
 await expect(tiers.last()).toHaveValue('20')
 if(customize){
  await baseRate.fill('12')
  await tiers.first().fill('17,5')
  await page.getByRole('button',{name:'Remover faixa 2'}).click()
 }
 await page.getByRole('button',{name:'Liberar convite da indicação'}).click()
 await expect(page.getByText(/Convite liberado/)).toBeVisible()
 await expect(page.getByRole('heading',{name:'Pedidos de promotores indicados'})).toHaveCount(0)
 expect(calls).toEqual([{action:'approve_request',payload:customize
  ?{eventId,requestId,name:'Maria',mode:'percent',value:1200,tiers:[{units:30,rateBps:1750}]}
  :{eventId,requestId,expectedCommission:commission}}])
})

test('existing promoter copies a recruiting link and sees the two bonus levels separately',async({page,context})=>{
 await context.grantPermissions(['clipboard-read','clipboard-write'])
 await mockApi(page)
 await reviewedLegal(page)
 await program(page)
 const salesToken=randomUUID()
 const networkToken=randomUUID()
 await page.route('https://*.supabase.co/rest/v1/rpc/event_sales_promoters_api',route=>route.fulfill({json:[{
  id:randomUUID(),event_id:eventId,event_title:'Virada de teste',event_slug:'reveillon-exclusive-2027',
  active:true,event_published:true,commission_mode:'percent',commission_value:1000,referral_secret:salesToken,
  network_token:networkToken,network_bonus_cents:350,network_levels:[
   {level:1,bonus_cents:50,sales_cents:10000},{level:2,bonus_cents:300,sales_cents:60000},
  ],tickets:1,sales_cents:20000,commission_cents:2000,orders:[],
 }]}))
 await login(page,'cliente','/minhas-divulgacoes')
 await page.getByRole('button',{name:'Somente essenciais'}).click()
 await expect(page.getByLabel('Link de divulgação')).toHaveValue(new RegExp('ep='+salesToken))
 await page.getByRole('button',{name:'Gerar link de indicação'}).click()
 await page.getByRole('button',{name:'Copiar link de indicação'}).click()
 const recruiting=page.getByRole('region',{name:'Link para novos licenciados'})
 await expect(recruiting.getByRole('textbox',{name:'Link para novos licenciados',exact:true})).toHaveValue(new RegExp('/indicacao-promotor/'+networkToken+'$'))
 expect(await page.evaluate(()=>navigator.clipboard.readText())).toContain(networkToken)
 await expect(recruiting.getByText(/0,5%/)).toHaveCount(0)
 await expect(recruiting.getByRole('progressbar')).toHaveCount(0)
 const bonuses=page.locator('details.event-sales-bonus')
 await bonuses.getByText(/Bônus por indicar promotores.*3,50/).click()
 await expect(bonuses.getByText(/1º nível/)).toBeVisible()
 await expect(bonuses.getByText(/2º nível/)).toBeVisible()
 await expect(bonuses.getByText(/3º nível/)).toHaveCount(0)
})

test('link help distinguishes new licensees from venue registration and opens the actual team',async({page})=>{
 await page.setViewportSize({width:390,height:844})
 const welcome=page.getByRole('dialog',{name:'Copie seu link de promotor e comece a indicar!'})
 await page.addLocatorHandler(welcome,welcomeDialog=>welcomeDialog.getByRole('button',{name:'Ir para meu painel',exact:true}).click(),{times:1})
 await mockApi(page)
 await reviewedLegal(page)
 await program(page,{
  profile:djProfile,
  rates:[{id:rate,first_rate_bps:1000,recurring_rate_bps:400,first_events:15}],
 })
 const memberId=randomUUID(), directId=randomUUID(), networkToken=randomUUID()
 await page.route('https://*.supabase.co/rest/v1/rpc/event_sales_promoters_api',route=>route.fulfill({json:[{
  id:memberId,event_id:eventId,event_title:'Virada de teste',event_slug:'reveillon-exclusive-2027',
  active:true,event_published:true,commission_mode:'percent',commission_value:1000,referral_secret:randomUUID(),
  network_token:networkToken,network_bonus_cents:300,network_members:[
   {id:directId,parent_id:memberId,name:'Maria',level:1,tickets:7,bonus_cents:100,rate_bps:100},
   {id:randomUUID(),parent_id:directId,name:'Pedro',level:2,tickets:20,bonus_cents:200,rate_bps:200},
  ],tickets:1,sales_cents:20000,commission_cents:2000,orders:[],
 }]}))
 await login(page,'cliente','/promotores')
 await page.getByRole('button',{name:'Somente essenciais'}).click()
 await expect(page.getByLabel('Link para cadastrar baladas',{exact:true})).toHaveValue(new RegExp('/indicacao/'+token+'$'))
 const venues=page.locator('summary[aria-label="Como funciona o link para cadastrar baladas"]')
 await venues.focus()
 await page.keyboard.press('Enter')
 const venueHelp=venues.locator('..')
 await expect(venueHelp.getByText(/nos primeiros 15 eventos elegíveis/)).toBeVisible()
 await expect(venueHelp.getByText(/taxa líquida recebida pela plataforma/)).toBeVisible()
 await expect(venueHelp.getByText(/35%/)).toHaveCount(0)

 const invite=page.getByRole('region',{name:'Link para novos licenciados'})
 await invite.locator('summary[aria-label="Como funciona o link para novos licenciados"]').click()
 await expect(invite.getByText(/35% por venda/)).toBeVisible()
 await expect(invite.getByText(/15 eventos elegíveis/)).toHaveCount(0)
 await invite.getByRole('button',{name:'Gerar link de indicação'}).click()
 await expect(invite.getByRole('textbox',{name:'Link para novos licenciados',exact:true})).toHaveValue(new RegExp('/indicacao-promotor/'+networkToken+'$'))
 await invite.getByRole('link',{name:'Ver meus licenciados'}).click()
 await expect(page).toHaveURL(new RegExp('#meus-licenciados-'+memberId+'$'))
 const team=page.getByRole('region',{name:'Meus licenciados'})
 await expect(team.getByText('Maria',{exact:true})).toBeVisible()
 await team.getByText('Indicações de Maria',{exact:false}).click()
 const pedro=team.getByRole('article').filter({has:page.getByText('Pedro',{exact:true})})
 await expect(pedro).toBeVisible()
 await expect(pedro.getByText(/R\$\s*2,00.*2%/)).toBeVisible()
 expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true)
})

test('existing promoter accepts the displayed revision and keeps the same sales link',async({page})=>{
 await mockApi(page)
 await reviewedLegal(page)
 await program(page)
 const memberId=randomUUID()
 const revisionId=randomUUID()
 const salesToken=randomUUID()
 const newTiers=[{units:20,rateBps:1500}]
 let accepted=false
 await page.route('https://*.supabase.co/rest/v1/rpc/event_sales_promoters_api',route=>{
  const request=route.request().postDataJSON()
  if(request.action==='accept_tiers'){
   expect(request.payload).toEqual({id:memberId,revisionId,tiers:newTiers,accepted:true})
   accepted=true
   return route.fulfill({json:{ok:true}})
  }
  return route.fulfill({json:[{
   id:memberId,event_id:eventId,event_title:'Virada de teste',event_slug:'reveillon-exclusive-2027',
   active:true,event_published:true,commission_mode:'percent',commission_value:1000,
   referral_secret:salesToken,tickets:21,sales_cents:21000,commission_cents:2100,orders:[],
   commission_tiers:accepted?newTiers:[],
   tier_revision:accepted?revisionId:null,
   pending_tier_change:accepted?null:{id:revisionId,tiers:newTiers},
  }]})
 })
 await login(page,'cliente','/minhas-divulgacoes')
 await page.getByRole('button',{name:'Somente essenciais'}).click()
 const proposal=page.getByRole('form',{name:'Proposta de faixas de comissão'})
 const accept=proposal.getByRole('button',{name:'Aceitar mudança de comissão'})
 await expect(proposal.getByText('15% a partir da 20ª unidade vendida',{exact:true})).toBeVisible()
 await expect(accept).toBeDisabled()
 await proposal.getByRole('checkbox',{name:'Li e aceito estas condições de comissão.'}).check()
 await accept.click()
 await expect(proposal).toHaveCount(0)
 await expect(page.getByText(/Faixa atual/)).toContainText('15%')
 await expect(page.getByLabel('Link de divulgação')).toHaveValue(new RegExp('ep='+salesToken))
 expect(accepted).toBe(true)
})

test('buyer cannot open a blocked ticket through the promoter link and normal sales remain visible',async({page})=>{
 await mockApi(page,{price:6000})
 await reviewedLegal(page)
 await program(page)
 const token=randomUUID()
 await page.route('https://*.supabase.co/rest/v1/rpc/event_sales_restricted_tickets',route=>{
  expect(route.request().postDataJSON()).toEqual({target_event:eventId,token})
  return route.fulfill({json:{available:true,blocked_ticket_ids:[batch]}})
 })
 await page.goto('/evento/reveillon-exclusive-2027?ep='+token+'#ingressos')
 await page.getByRole('button',{name:'Somente essenciais'}).click()
 await expect(page.getByText('Este link ainda não tem ingressos disponíveis.')).toBeVisible()
 await expect(page.locator('.ticket-option')).toHaveCount(0)
 await page.goto('/checkout?'+new URLSearchParams({event:eventId,ticket:batch,ep:token,q:'1'}))
 await expect(page.getByRole('heading',{name:'Este ingresso não está disponível pelo link deste promotor.'})).toBeVisible()
 await expect(page.getByRole('button',{name:'Compra rápida sem conta'})).toHaveCount(0)
 await page.goto('/evento/reveillon-exclusive-2027#ingressos')
 await expect(page.locator('.ticket-option').filter({hasText:'Pista'})).toBeVisible()
})

test('new promoter reads and accepts exact monthly terms while joining',async({page})=>{
 await mockApi(page)
 await reviewedLegal(page)
 await program(page)
 const secret=randomUUID(), policyId=randomUUID()
 const terms={
  own:[{units:0,rateBps:1000},{units:100,rateBps:2500}],
  first:[{units:0,rateBps:0},{units:7,rateBps:100}],
  second:[{units:0,rateBps:0},{units:10,rateBps:100}],
  rewards:[{units:50,title:'Combo de Jack'}],
 }
 let joined=false
 await page.route('https://*.supabase.co/rest/v1/rpc/event_sales_invite_info',route=>route.fulfill({json:{
  eventId,eventTitle:'Virada de teste',name:'Gabi',available:true,mode:'percent',value:1000,
  monthlyAgreement:{id:policyId,terms,startingRateBps:1200,bonusBps:200,levelName:'Prata'},
 }}))
 await page.route('https://*.supabase.co/rest/v1/rpc/event_sales_promoters_api',route=>{
  const {action,payload}=route.request().postDataJSON()
  if(action==='join'){
   expect(payload).toEqual({secret,accepted:true,monthlyPolicyId:policyId,monthlyTerms:terms,expectedStartingRateBps:1200,expectedBonusBps:200})
   joined=true
   return route.fulfill({json:{ok:true}})
  }
  return route.fulfill({json:joined?[{id:policyId,event_id:eventId,event_title:'Virada de teste',commission_mode:'percent',commission_value:1000}]:[]})
 })
 await login(page,'cliente','/convite-divulgador/'+secret)
 await page.getByRole('button',{name:'Somente essenciais'}).click()
 await expect(page.getByText('Até 35% somando as comissões.')).toBeVisible()
 await expect(page.getByText('Prata · +2 p.p.')).toBeVisible()
 await expect(page.getByText(/Você começa com 12% neste evento/)).toBeVisible()
 await expect(page.getByText(/50 unidades · Combo de Jack/)).toBeVisible()
 const submit=page.getByRole('button',{name:'Aceitar convite e gerar meu link'})
 await expect(submit).toBeDisabled()
 await page.getByRole('checkbox',{name:/Li e aceito as condições/}).check()
 await submit.click()
 await expect(page.getByText(/Você já está cadastrado neste evento/)).toBeVisible()
 expect(joined).toBe(true)
})
