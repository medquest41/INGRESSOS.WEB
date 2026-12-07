import { readFile } from 'node:fs/promises'
import { PDFDocument } from 'pdf-lib'
import {test,expect} from './support/offline-network.js'
async function seed(page,role='organizador',units){
 await page.addInitScript(({role,units})=>{
  if(localStorage.getItem('local-sale-seeded'))return;localStorage.setItem('local-sale-seeded','1');localStorage.setItem('ingressos_cookies',JSON.stringify({essential:true,analytics:false,version:16}))
  localStorage.setItem('ingressos_auth_users_v1',JSON.stringify([{id:'issuer',name:'Organizador teste',email:'issuer@example.test',role,organizerId:'org',organizerName:'Org teste',active:true}]))
  localStorage.setItem('ingressos_auth_session_v1','issuer')
  const reservedUnits=units??[{id:'mesa',name:'Mesa VIP 01',type:'camarote',reservationKind:'table',unitNumber:1,available:1,wristbands:4,price:389,active:true}]
  localStorage.setItem('ingressos_platform_v2',JSON.stringify({events:[{id:'event-local',slug:'venda-local-teste',title:'Evento local de teste',category:'FESTA',date:'31 de dezembro de 2026',time:'22:00',location:'Local teste',address:'Rua teste',city:'Cidade teste',organizerId:'org',organizerName:'Org teste',published:true,feeRate:.1,feePayer:'buyer',activityMode:'off',ticketTypes:[...reservedUnits,{id:'pista',name:'Pista',type:'individual',available:10,price:50,active:true}]}],orders:[],coupons:[],history:[]}))
 },{role,units})
}
for(const width of [390,1280])test('local cash sale with no personal data issues four originals without fee and downloads existing PDF '+width,async({page})=>{
 await page.setViewportSize({width,height:1000});await seed(page);await page.goto('/admin/evento/event-local/dashboard');await page.getByRole('link',{name:'Gerar ingresso',exact:true}).click()
 await expect(page.getByRole('heading',{name:'Gerar ingresso — venda local',exact:true})).toBeVisible();await page.getByLabel('Ingresso',{exact:true}).selectOption('unit-category:table');await page.getByRole('complementary',{name:'Lista de unidades'}).getByRole('button',{name:/Mesa 01/}).click()
 await expect(page.getByText('Total a receber: R$ 389,00',{exact:true})).toBeVisible();await expect(page.getByLabel('Quantidade de unidades')).toBeDisabled()
 await page.getByRole('checkbox',{name:/Confirmo que recebi/}).check();await page.getByRole('checkbox',{name:/Conferi presencialmente/}).check()
 await page.locator('.local-sale-panel').screenshot({path:'test-results-local-sale/formulario-'+width+'.png'})
 await page.getByRole('button',{name:'Confirmar recebimento e gerar ingressos',exact:true}).click();const dialog=page.getByRole('dialog',{name:'Ingressos já emitidos',exact:true});await expect(dialog).toBeVisible();await expect(dialog.locator('.my-ticket')).toHaveCount(4)
 const codes=await dialog.locator('.my-ticket').evaluateAll(items=>items.map(item=>item.dataset.code));expect(new Set(codes).size).toBe(4);await expect(dialog.locator('.my-ticket').first()).toContainText('Venda local')
 const downloading=page.waitForEvent('download')
 await dialog.getByRole('button',{name:'PDF de todos os ingressos válidos (4 por página)',exact:true}).click()
 const download=await downloading
 expect(download.suggestedFilename()).toMatch(/\.pdf$/i)
 const pdf=await PDFDocument.load(await readFile(await download.path()))
 expect(pdf.getPageCount()).toBe(1)
 await expect(dialog.locator('.my-ticket').first()).toHaveAttribute('data-code',codes[0]);await dialog.screenshot({path:'test-results-local-sale/ingressos-'+width+'.png'})
 await dialog.getByRole('button',{name:'Fechar',exact:true}).click();await page.getByRole('button',{name:'Ver ingressos e baixar PDF'}).click();await expect(page.getByRole('dialog').locator('.my-ticket')).toHaveCount(4)
 const state=await page.evaluate(()=>JSON.parse(localStorage.getItem('ingressos_platform_v2')));expect(state.orders).toHaveLength(1);expect(state.orders[0].total).toBe(389);expect(state.orders[0].platformFee).toBe(0);expect(state.orders[0].saleChannel).toBe('local');expect(state.orders[0].buyer.cpf).toBe(null)
 expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true)
})
test('identity is optional but supplied CPF must be valid; ordinary ticket stock is respected',async({page})=>{
 await seed(page,'admin');await page.goto('/admin/evento/event-local/local_sale');await page.getByLabel('Ingresso',{exact:true}).selectOption('pista');await page.getByLabel('Quantidade de unidades').fill('2');await page.getByLabel('Nome ou identificação (opcional)').fill('Comprador teste');await page.getByLabel('CPF (opcional)',{exact:true}).fill('11111111111');await page.getByRole('checkbox',{name:/Confirmo que recebi/}).check();await page.getByRole('checkbox',{name:/Conferi presencialmente/}).check();await page.getByRole('button',{name:'Confirmar recebimento e gerar ingressos'}).click();await expect(page.getByRole('alert')).toContainText('CPF opcional')
 await page.getByLabel('CPF (opcional)',{exact:true}).fill('52998224725');await page.getByRole('button',{name:'Confirmar recebimento e gerar ingressos'}).click();await expect(page.getByRole('dialog').locator('.my-ticket')).toHaveCount(2);await expect(page.getByRole('dialog').locator('.my-ticket').first()).toContainText('Comprador teste')
 const order=await page.evaluate(()=>JSON.parse(localStorage.getItem('ingressos_platform_v2')).orders[0]);expect(order.total).toBe(100);expect(order.ticketCodes[1].holder.name).toBe('Venda local')
})
for(const role of ['financeiro','checkin'])test('non-issuer role cannot access local sale '+role,async({page})=>{
 await seed(page,role);await page.goto('/admin/evento/event-local/local_sale');await expect(page.getByRole('link',{name:'Gerar ingresso',exact:true})).toHaveCount(0);await expect(page.getByRole('button',{name:'Confirmar recebimento e gerar ingressos'})).toHaveCount(0)
})

for(const [kind,name,width] of [['table','Mesa VIP',390],['camarote','Camarote',1280]])test('VENDIDO is visible and non-purchasable only on the marked '+kind,async({page},testInfo)=>{
 const [first,second]=[1,2].map(number=>({
  id:kind+'-'+number,name:name+' 0'+number,type:'camarote',reservationKind:kind,
  unitNumber:number,available:1,wristbands:kind==='table'?4:15,price:389,active:true,
 }))
 const publicUnitName=unit=>kind==='table'?'Mesa 0'+unit.unitNumber:unit.name
 await page.setViewportSize({width,height:1000})
 await seed(page,'organizador',[first,second])
 async function openUnit(){
  await page.goto('/admin/evento/event-local/dashboard')
  await page.getByRole('button',{name:'Editar este evento',exact:true}).click()
  await page.getByText('Ingressos e preços',{exact:true}).click()
  const card=page.locator('.ticket-batch-editor').filter({hasText:first.name})
  await card.locator('summary').first().click()
  return card
 }
 async function openPublicUnits(){
  await page.goto('/evento/venda-local-teste')
  const chooser=kind==='table'
   ?page.getByRole('button',{name:/Mesas VIP.*Escolher número/})
   :page.getByRole('button',{name:'Escolher unidade por categoria e número',exact:true})
  await chooser.click()
  const units=page.getByRole('complementary',{name:'Lista de unidades'})
  if(kind==='table')await expect(units.locator('.unit-number-grid')).toBeVisible()
  return units
 }
 const card=await openUnit()
 const draftPrice=card.getByLabel('Preço do ingresso (R$)',{exact:true})
 await draftPrice.fill('499')
 await card.getByRole('button',{name:'Marcar como vendido presencialmente',exact:true}).click()
 await expect(card.getByRole('status')).toHaveText('Venda presencial marcada.')
 await expect(draftPrice).toHaveValue('499')
 await expect(card.locator('summary').first()).toContainText('Vendido presencialmente')
 const saved=await page.evaluate(()=>JSON.parse(localStorage.getItem('ingressos_platform_v2')))
 expect(saved.events[0].ticketTypes.find(ticket=>ticket.id===first.id).price).toBe(389)
 expect(saved.orders).toHaveLength(0)

 const units=await openPublicUnits()
 await units.getByRole('checkbox',{name:'Só disponíveis'}).uncheck()
 const soldUnit=units.locator('button[data-unit-state="sold"]').filter({hasText:publicUnitName(first)})
 await expect(soldUnit).toBeDisabled()
 await expect(soldUnit).toHaveCSS('opacity','1')
 const banner=soldUnit.locator('.unit-sold-banner')
 await expect(banner).toBeVisible()
 await expect(banner).toHaveText(/^VENDIDO$/)
 const {color,size}=await banner.evaluate(element=>{
  const style=getComputedStyle(element)
  return {color:style.color.match(/\d+/g).map(Number),size:parseFloat(style.fontSize)}
 })
 expect(color[0]).toBeGreaterThan(Math.max(color[1],color[2])+50)
 expect(size).toBeGreaterThanOrEqual(20)
 await expect(units.getByRole('button',{name:new RegExp(publicUnitName(second)+'.*Disponível')})).toBeEnabled()
 await units.screenshot({path:testInfo.outputPath('sold-unit.png')})
 await page.goto('/checkout?event=event-local&ticket='+first.id+'&q=1')
 await expect(page.getByRole('heading',{name:new RegExp(first.name+' já foi vendido presencialmente')})).toBeVisible()
 const restored=await openUnit()
 await restored.getByRole('button',{name:'Desfazer marcação de vendido',exact:true}).click()
 await expect(restored.getByRole('button',{name:'Marcar como vendido presencialmente',exact:true})).toBeVisible()
 const refreshedUnits=await openPublicUnits()
 await expect(refreshedUnits.getByRole('button',{name:new RegExp(publicUnitName(first)+'.*Disponível')})).toBeEnabled()
})

for(const kind of ['table','camarote'])test('numbered '+kind+' selection uses exact unit and includes every configured QR',async({page})=>{
 await seed(page)
 await page.addInitScript(({kind})=>{
  const state=JSON.parse(localStorage.getItem('ingressos_platform_v2'))
  state.events[0].ticketTypes=Array.from({length:16},(_,i)=>({id:'unit-'+(i+1),name:(kind==='table'?'Mesa ':'Camarote ')+String(i+1).padStart(2,'0'),type:'camarote',reservationKind:kind,unitNumber:i+1,active:true,available:1,wristbands:kind==='table'?4:15,price:389}))
  state.events[0].ticketTypes.push({id:'other-kind',name:kind==='table'?'Camarote 99':'Mesa 99',type:'camarote',reservationKind:kind==='table'?'camarote':'table',unitNumber:99,active:true,available:1,wristbands:8,price:1500})
  localStorage.setItem('ingressos_platform_v2',JSON.stringify(state))
 },{kind})
 await page.goto('/admin/evento/event-local/local_sale')
 await page.getByLabel('Ingresso',{exact:true}).selectOption('unit-category:'+kind)
 const list=page.getByRole('complementary',{name:'Lista de unidades'})
 await expect(list.locator('.unit-results button')).toHaveCount(16)
 await expect(list).not.toContainText('99')
 await list.getByRole('button',{name:new RegExp((kind==='table'?'Mesa':'Camarote')+' 16')}).click()
 const count=kind==='table'?4:15
 await expect(page.getByRole('textbox',{name:/Nome do participante/})).toHaveCount(count)
 await page.getByLabel('Nome do participante '+count,{exact:true}).fill('Última convidada')
 await page.getByRole('checkbox',{name:/Confirmo que recebi/}).check()
 await page.getByRole('checkbox',{name:/Conferi presencialmente/}).check()
 await page.getByRole('button',{name:'Confirmar recebimento e gerar ingressos',exact:true}).click()
 const dialog=page.getByRole('dialog',{name:'Ingressos já emitidos'})
 await expect(dialog.locator('.my-ticket')).toHaveCount(count)
 await expect(dialog.locator('.my-ticket').last()).toContainText('Última convidada')
 const order=await page.evaluate(()=>JSON.parse(localStorage.getItem('ingressos_platform_v2')).orders[0])
 expect(order.ticketId).toBe('unit-16');expect(order.platformFee).toBe(0)
 expect(new Set(order.ticketCodes.map(t=>t.code)).size).toBe(count)
 await dialog.getByRole('button',{name:'Fechar',exact:true}).click()
 await page.getByRole('button',{name:'Nova venda local',exact:true}).click()
 await page.getByLabel('Ingresso',{exact:true}).selectOption('unit-category:'+kind)
 await expect(page.getByRole('complementary').locator('.unit-results button')).toHaveCount(15)
})

test('three separate named cash tickets download in a single PDF',async({page})=>{
 await page.setViewportSize({width:390,height:900})
 await seed(page)
 await page.goto('/admin/evento/event-local/local_sale')
 await page.getByLabel('Ingresso',{exact:true}).selectOption('pista')
 const quantity=page.getByLabel('Quantidade de unidades')
 const names=page.getByRole('textbox',{name:/Nome do participante/})
 await expect(names).toHaveCount(1)
 await quantity.fill('3')
 await expect(names).toHaveCount(3)
 const holders=['Ana Teste','Bruno Teste','Célia Teste']
 for(const [index,name] of holders.entries())await names.nth(index).fill(name)
 await quantity.fill('2')
 await expect(names).toHaveCount(2)
 await quantity.fill('3')
 await expect(names.nth(2)).toHaveValue(holders[2])
 await page.getByRole('checkbox',{name:/Confirmo que recebi/}).check()
 await page.getByRole('checkbox',{name:/Conferi presencialmente/}).check()
 await page.getByRole('button',{name:'Confirmar recebimento e gerar ingressos',exact:true}).click()
 const dialog=page.getByRole('dialog',{name:'Ingressos já emitidos'})
 const tickets=dialog.locator('.my-ticket')
 await expect(tickets).toHaveCount(3)
 const codes=await tickets.evaluateAll(items=>items.map(item=>item.dataset.code))
 expect(new Set(codes).size).toBe(3)
 for(const [index,name] of holders.entries())await expect(tickets.nth(index)).toContainText(name)
 const downloading=page.waitForEvent('download')
 await dialog.getByRole('button',{name:/PDF de todos os ingressos/}).click()
 const download=await downloading
 expect(download.suggestedFilename()).toMatch(/\.pdf$/i)
 const pdf=await PDFDocument.load(await readFile(await download.path()))
 expect(pdf.getPageCount()).toBe(1)
})

test('organizer edits the sale title and amount next to each other while preserving catalog',async({page})=>{
 await page.setViewportSize({width:1280,height:1000});await seed(page)
 await page.goto('/admin/evento/event-local/local_sale')
 await page.getByLabel('Ingresso',{exact:true}).selectOption('pista')
 const name=page.getByLabel('Nome do ingresso nesta venda',{exact:true}),price=page.getByLabel('Valor por unidade nesta venda (R$)',{exact:true})
 await expect(name).toHaveValue('Pista');await expect(price).toHaveValue('50')
 await name.fill('Ingresso presencial especial');await price.fill('40')
 await page.locator('.event-visual-shortcut-slot').screenshot({path:'test-results-local-sale/botao-gerar-ingresso-1280.png'})
 await page.locator('.local-sale-overrides').screenshot({path:'test-results-local-sale/editar-nome-valor-1280.png'})
 await page.getByLabel('Quantidade de unidades').fill('2')
 await expect(page.getByText('Total a receber: R$ 80,00',{exact:true})).toBeVisible()
 const nameBox=await name.boundingBox(),priceBox=await price.boundingBox();expect(Math.abs(nameBox.y-priceBox.y)).toBeLessThan(3)
 await page.getByRole('checkbox',{name:/Confirmo que recebi/}).check();await page.getByRole('checkbox',{name:/Conferi presencialmente/}).check()
 await page.getByRole('button',{name:'Confirmar recebimento e gerar ingressos',exact:true}).click()
 await expect(page.getByRole('dialog').locator('.my-ticket')).toHaveCount(2)
 await expect(page.getByRole('dialog').locator('.my-ticket').first()).toContainText('Ingresso presencial especial')
 const state=await page.evaluate(()=>JSON.parse(localStorage.getItem('ingressos_platform_v2')))
 expect(state.events[0].ticketTypes.find(t=>t.id==='pista').price).toBe(50)
 expect(state.events[0].ticketTypes.find(t=>t.id==='pista').name).toBe('Pista')
 expect(state.orders[0].total).toBe(80);expect(state.orders[0].platformFee).toBe(0)
})
