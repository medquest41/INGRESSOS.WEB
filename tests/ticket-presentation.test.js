import test from 'node:test'
import assert from 'node:assert/strict'
import {publicTicketOptions,publicTicketOutOfStock,ticketHighlightLabel} from '../src/utils/ticketPresentation.js'
test('deleted inactive tickets disappear while sold-out and scheduled active tickets remain',()=>{
 const deleted={id:'deleted',name:'novoteste',type:'individual',active:false,available:1,remaining:0}
 const soldOut={id:'sold-out',type:'individual',active:true,remaining:0}
 const scheduled={id:'scheduled',type:'individual',active:true,startsAt:'2099-01-01T00:00:00Z'}
 const event={ticketTypes:[deleted,soldOut,scheduled]}
 assert.deepEqual(publicTicketOptions(event).map(t=>t.id),['sold-out','scheduled'])
 assert.equal(event.ticketTypes[0],deleted)
})
test('inactive numbered units do not resurrect deleted category cards',()=>{
 const unit={id:'table',type:'camarote',reservationKind:'table',unitNumber:1,reservationCategoryId:'tables',active:false}
 const parent={id:'parent',numberedCategoryId:'tables',active:false}
 assert.deepEqual(publicTicketOptions({ticketTypes:[parent,unit]}),[])
 assert.equal(publicTicketOptions({ticketTypes:[parent,{...unit,active:true}]}).length,1)
})
test('stock ordering reads the catalog balance for gated lots and the units for numbered categories',()=>{
 const parent={id:'parent',numberedCategoryId:'table',remaining:0}
 const unit={id:'unit',type:'camarote',reservationKind:'table',unitNumber:1,remaining:1,open:false}
 const event={ticketTypes:[parent,unit]}
 const gated=()=>0
 assert.equal(publicTicketOutOfStock(event,{remaining:9,open:false},null,gated),false)
 assert.equal(publicTicketOutOfStock(event,{remaining:0,open:true},null,gated),true)
 assert.equal(publicTicketOutOfStock(event,parent,{id:'table'},gated),false)
 assert.equal(publicTicketOutOfStock({ticketTypes:[parent,{...unit,soldInPerson:true}]},parent,{id:'table'},gated),true)
})
test('new groups and unnumbered units stay visible; numbered units use map and retired history stays hidden',()=>{
 const ticketTypes=[{id:'individual',type:'individual'},{id:'group',type:'camarote',reservationKind:'group'},{id:'unit',type:'camarote'},{id:'room',type:'camarote',unitNumber:15},{id:'table',type:'camarote',reservationKind:'table',unitNumber:1},{id:'old',type:'individual',retiredForSales:true}]
 assert.deepEqual(publicTicketOptions({ticketTypes}).map(t=>t.id),['individual','group','unit','unit-category:camarote','unit-category:table'])
})
test('highlight is optional and limited to known editorial choices',()=>{
 assert.equal(ticketHighlightLabel({highlight:'popular'}),'Mais vendido')
 assert.equal(ticketHighlightLabel({highlight:'value'}),'Melhor custo-benefício')
 assert.equal(ticketHighlightLabel({}),'')
 assert.equal(ticketHighlightLabel({highlight:'<script>'}),'')
})

test('numbered tables remain discoverable when public API omits inactive parent',()=>{
 const tables=Array.from({length:16},(_,i)=>({id:'mesa-'+(i+1),name:'COMBO — Mesa '+(i+1),type:'camarote',reservationKind:'table',reservationCategoryId:'tables-offer',reservationCategoryName:'COMBO VIP',tableOfferId:'offer',unitNumber:i+1,active:true,wristbands:4,available:1,price:389}))
 const event={ticketTypes:tables}
 const cards=publicTicketOptions(event)
 assert.equal(cards.length,1);assert.equal(cards[0].name,'COMBO VIP');assert.equal(cards[0].numberedCategoryId,'tables-offer');assert.equal(cards[0].type,'category')
 assert.equal(publicTicketOptions({ticketTypes:[...tables,{id:'offer',name:'COMBO VIP',numberedCategoryId:'tables-offer',active:false}]}).length,1)
 assert.equal(publicTicketOptions({ticketTypes:tables.map(t=>({...t,retiredForSales:true}))}).length,0)
 assert.equal(event.ticketTypes.length,16);assert.equal(event.ticketTypes[0].id,'mesa-1')
})

test('one table highlight appears on offer card and siblings, without leaking into other offers',()=>{
 const first={id:'m1',type:'camarote',reservationKind:'table',unitNumber:1,reservationCategoryId:'a',tableOfferId:'parent',highlight:'value'}
 const second={...first,id:'m2',unitNumber:2,highlight:''};const other={...second,id:'m3',reservationCategoryId:'b',tableOfferId:'other'};const event={ticketTypes:[second,other,first]}
 assert.equal(ticketHighlightLabel(second,event),'Melhor custo-benefício');assert.equal(ticketHighlightLabel(other,event),'');assert.equal(ticketHighlightLabel(publicTicketOptions(event).find(t=>t.numberedCategoryId==='a')),'Melhor custo-benefício');assert.equal(second.highlight,'')
})

test('custom text and last-tickets highlights inherit without HTML interpretation',()=>{
 const first={id:'m1',type:'camarote',reservationKind:'table',unitNumber:1,reservationCategoryId:'a',highlight:'custom',highlightText:'  Especial   para amigos  '},second={...first,id:'m2',unitNumber:2,highlight:'',highlightText:''},event={ticketTypes:[first,second]}
 assert.equal(ticketHighlightLabel(second,event),'Especial para amigos');assert.equal(ticketHighlightLabel(publicTicketOptions(event)[0]),'Especial para amigos');assert.equal(ticketHighlightLabel({highlight:'last'}),'Últimos ingressos');assert.equal(ticketHighlightLabel({highlight:'custom',highlightText:''}),'');assert.equal(ticketHighlightLabel({highlight:'custom',highlightText:'x'.repeat(80)}).length,48);assert.equal(ticketHighlightLabel({highlight:'custom',highlightText:'<b>VIP</b>'}),'<b>VIP</b>')
})

test('legacy CAMAROTE selector inherits highlights from numbered rooms',()=>{const alias={id:'alias',type:'individual',name:'CAMAROTE',available:16},a={id:'r1',type:'camarote',unitNumber:1,name:'Camarote 01',highlight:'custom',highlightText:'Máxima exclusividade'},b={id:'r2',type:'camarote',unitNumber:2,name:'Camarote 02'};const event={ticketTypes:[alias,a,b]};assert.equal(ticketHighlightLabel(alias,event),'Máxima exclusividade');assert.equal(ticketHighlightLabel(b,event),'Máxima exclusividade');assert.equal(ticketHighlightLabel(publicTicketOptions(event)[0]),'Máxima exclusividade')})
