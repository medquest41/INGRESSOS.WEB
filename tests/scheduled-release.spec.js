import {test,expect} from './support/offline-network.js'
const start='2026-11-06T12:01:00Z'

for(const width of [390,1280])test('ticket sales come before the lineup and depleted options come last '+width,async({page})=>{
 await page.setViewportSize({width,height:900})
 await page.emulateMedia({reducedMotion:'reduce'})
 await page.addInitScript(()=>{
  localStorage.setItem('ingressos_cookies',JSON.stringify({essential:true,analytics:false,version:16}))
  const event={
   id:'virada-teste',slug:'virada-teste',title:'Réveillon de teste',category:'FESTA',date:'1 de janeiro de 2027',
   time:'22:00',location:'Praia de teste',city:'Cidade de teste',description:'Sobre a virada.',published:true,activityMode:'off',attractions:['DJ de teste'],
   ticketTypes:[
    {id:'camping',name:'Camping',type:'individual',active:false,available:5,price:189.9,highlight:'soldout',soldOutDays:3},
    {id:'vip',name:'Ingresso VIP',type:'individual',active:true,available:10,price:94.5},
    {id:'promo',name:'Pista promocional',type:'individual',active:true,available:1,price:49.89},
    {id:'future',name:'Lote futuro',type:'individual',active:true,available:20,price:100,startsAt:'2099-01-01T00:00:00Z'},
    {id:'mesas',name:'Mesas VIP',type:'category',numberedCategoryId:'table',active:false,available:0,price:0},
    {id:'mesa-1',name:'Mesa VIP 01',type:'camarote',unitNumber:1,reservationKind:'table',active:true,available:1,price:390,wristbands:4},
    {id:'rooms',name:'Camarotes',type:'category',numberedCategoryId:'camarote',active:false,available:0,price:0},
    {id:'room-1',name:'Camarote 01',type:'camarote',unitNumber:1,active:true,available:1,soldInPerson:true,price:1500,wristbands:15},
    {id:'pista',name:'2º lote',type:'individual',active:true,available:18,price:67.9},
   ],
  }
  const orders=[{id:'approved',eventId:event.id,ticketId:'promo',quantity:1,status:'approved'}]
  localStorage.setItem('ingressos_platform_v2',JSON.stringify({events:[event],orders,coupons:[],history:[]}))
 })

 await page.goto('/evento/virada-teste')
 const hero=page.getByRole('heading',{name:'Réveillon de teste'})
 const tickets=page.locator('#ingressos')
 await expect(hero).toBeVisible()
 await expect(hero.locator('../..')).toContainText('1 de janeiro de 2027')
 expect(await page.locator('.event-main > :is(.ticket-section,.attractions-section,.event-information,.event-seating)').evaluateAll(sections=>sections.map(section=>section.classList[0])))
  .toEqual(['ticket-section','attractions-section','event-information','event-seating'])
 await expect(tickets.locator('.ticket-options h3')).toHaveText(['Ingresso VIP','Lote futuro','Mesas VIP','2º lote','Camping','Pista promocional','Camarotes'])

 const option=name=>tickets.getByRole('button').filter({has:page.getByRole('heading',{name,exact:true})})
 await expect(option('Camping')).toBeDisabled()
 await expect(option('Camping')).toContainText('Esgotado em 3 dias')
 await expect(option('Pista promocional')).toBeDisabled()
 await expect(option('Lote futuro')).toContainText('Vendas abrem em')
 await expect(option('Mesas VIP')).toBeEnabled()
 await page.getByRole('link',{name:'Comprar ingresso',exact:true}).click()
 await expect(page).toHaveURL(/#ingressos$/)
 await expect(tickets.getByRole('heading',{name:'Ingressos disponíveis.'})).toBeInViewport()
 await option('Mesas VIP').click()
 const dialog=page.getByRole('dialog',{name:'Escolha sua unidade'})
 await expect(dialog).toBeVisible()
 await expect(dialog.getByRole('complementary',{name:'Lista de unidades'}).getByRole('button',{name:/Mesa 01/})).toBeEnabled()
 await dialog.getByRole('button',{name:'Fechar seleção de unidade'}).click()
 await option('Ingresso VIP').click()
 await tickets.getByRole('button',{name:'Continuar para checkout'}).click()
 await expect(page).toHaveURL(/\/checkout\?event=virada-teste&ticket=vip&q=1$/)
})

test('removed inactive ticket stays absent after reload without deleting its history',async({page})=>{
 await seed(page)
 await page.addInitScript(()=>{const state=JSON.parse(localStorage.getItem('ingressos_platform_v2'));state.events[0].ticketTypes.push({id:'deleted',type:'individual',name:'novoteste',active:false,available:1,price:1});localStorage.setItem('ingressos_platform_v2',JSON.stringify(state))})
 await page.goto('/evento/programado')
 await expect(page.locator('.ticket-options')).toBeVisible()
 await expect(page.locator('.ticket-options')).not.toContainText('novoteste')
 await page.reload()
 await expect(page.locator('.ticket-options')).not.toContainText('novoteste')
 expect(await page.evaluate(()=>JSON.parse(localStorage.getItem('ingressos_platform_v2')).events[0].ticketTypes.some(t=>t.id==='deleted'))).toBe(true)
})
async function seed(page,mixed=false){await page.addInitScript(({start,mixed})=>{if(localStorage.getItem('scheduled-seeded'))return;localStorage.setItem('scheduled-seeded','1');localStorage.setItem('ingressos_cookies',JSON.stringify({essential:true,analytics:false,version:16}));localStorage.setItem('ingressos_auth_users_v1',JSON.stringify([{id:'guest',name:'Visitante',role:'cliente',active:true,guest:true}]));localStorage.setItem('ingressos_auth_session_v1','guest');localStorage.setItem('ingressos_platform_v2',JSON.stringify({events:[{id:'event',slug:'programado',title:'Evento programado',whatsapp:'45999999999',price:1500,category:'FESTA',date:'31 de dezembro de 2026',time:'22:00',location:'Local teste',city:'Cidade teste',address:'Endereço teste',published:true,activityMode:'off',ticketTypes:[{id:'alias',type:'individual',name:'CAMAROTE',available:16,price:1500},{id:'r1',type:'camarote',name:'Camarote 01',unitNumber:1,reservationKind:'camarote',available:1,wristbands:15,price:1500,active:true,startsAt:mixed?null:start,highlight:'custom',highlightText:'Máxima exclusividade'},{id:'r2',type:'camarote',name:'Camarote 02',unitNumber:2,reservationKind:'camarote',available:1,wristbands:15,price:1500,active:true,startsAt:start},{id:'pista',type:'individual',name:'Pista futuro',price:50,available:20,active:true,startsAt:start}]}],orders:[],coupons:[],history:[]}))},{start,mixed})}
for(const width of [390,1280])test('scheduled rooms and ordinary tickets open on saved date automatically '+width,async({page})=>{await page.clock.install({time:new Date('2026-11-06T12:00:00Z')});await page.setViewportSize({width,height:1000});await seed(page);await page.goto('/evento/programado');const alias=page.locator('.ticket-option').filter({has:page.getByRole('heading',{name:'CAMAROTE',exact:true})}),pista=page.locator('.ticket-option').filter({has:page.getByRole('heading',{name:'Pista futuro',exact:true})});await expect(alias).toContainText('Máxima exclusividade');await expect(alias).toHaveClass(/ticket-upcoming/);await expect(alias).toBeDisabled();await expect(pista).toBeDisabled();await expect(alias.locator('time')).toContainText('09:01');await alias.screenshot({path:'test-results-ticket-release/camarote-programado-'+width+'.png'});await page.clock.fastForward(60200);await expect(alias).not.toHaveClass(/ticket-upcoming/);await expect(alias).toBeEnabled();await expect(pista).toBeEnabled();await alias.click();const dialog=page.getByRole('dialog');await expect(dialog.locator('.unit-highlight-label')).toHaveCount(2);await dialog.getByRole('complementary').getByRole('button',{name:/Camarote 02/}).click();await dialog.getByRole('button',{name:'Continuar para pagamento'}).click();await expect(page).toHaveURL(/ticket=r2/);expect(await page.evaluate(()=>JSON.parse(localStorage.getItem('ingressos_platform_v2')).orders.length)).toBe(0)})
test('mixed category keeps open room available and scheduled room visible but disabled',async({page})=>{await page.clock.install({time:new Date('2026-11-06T12:00:00Z')});await seed(page,true);await page.goto('/evento/programado');await page.locator('.ticket-option').filter({has:page.getByRole('heading',{name:'CAMAROTE',exact:true})}).click();const list=page.getByRole('dialog').getByRole('complementary');await expect(list.getByRole('button',{name:/Camarote 01/})).toBeEnabled();await expect(list.getByRole('button',{name:/Camarote 02/})).toBeDisabled();await expect(list.getByRole('button',{name:/Camarote 02/})).toContainText('Vendas abrem em');await page.clock.fastForward(60200);await expect(list.getByRole('button',{name:/Camarote 02/})).toBeEnabled();await expect(list.locator('time')).toHaveCount(0)})

test('saving the category start time schedules the real rooms without duplicating them',async({page})=>{await page.clock.install({time:new Date('2026-11-06T12:00:00Z')});await seed(page,true);await page.addInitScript(()=>{const users=JSON.parse(localStorage.getItem('ingressos_auth_users_v1'));users[0].role='admin';users[0].guest=false;users[0].email='admin@example.test';localStorage.setItem('ingressos_auth_users_v1',JSON.stringify(users));const state=JSON.parse(localStorage.getItem('ingressos_platform_v2'));const alias=state.events[0].ticketTypes[0];Object.assign(alias,{type:'camarote',reservationKind:'table',numberedCategoryId:'table-test',available:1,wristbands:15,active:false,tableCount:2,tableStart:1});for(const room of state.events[0].ticketTypes.filter(t=>['r1','r2'].includes(t.id)))Object.assign(room,{reservationKind:'table',reservationCategoryId:'table-test',reservationCategoryName:'Combo teste',tableOfferId:alias.id});localStorage.setItem('ingressos_platform_v2',JSON.stringify(state))});await page.goto('/admin?tab=events');await page.getByRole('button',{name:'Editar',exact:true}).click();const section=page.getByRole('group',{name:'Ingressos e preços',exact:true});await section.locator('summary').first().click();const editor=section.locator('.ticket-batch-editor').first();await editor.locator('summary').first().click();await editor.getByText('Período de venda e ordem dos lotes',{exact:true}).click();await editor.getByLabel('Começar as vendas em',{exact:true}).fill('2026-11-06T09:05');await page.getByRole('button',{name:'Salvar ingressos e preços',exact:true}).click();await expect(page.getByRole('button',{name:'Editar',exact:true})).toBeVisible();const state=await page.evaluate(()=>JSON.parse(localStorage.getItem('ingressos_platform_v2')));const rooms=state.events[0].ticketTypes.filter(t=>['r1','r2'].includes(t.id));expect(rooms).toHaveLength(2);expect(rooms.every(t=>t.startsAt==='2026-11-06T12:05:00.000Z'&&t.available===1)).toBe(true);expect(state.orders).toHaveLength(0);await page.goto('/evento/programado');const alias=page.locator('.ticket-option').filter({has:page.getByRole('heading',{name:'CAMAROTE',exact:true})});await expect(alias).toBeDisabled();await expect(alias.locator('time')).toContainText('09:05')})
