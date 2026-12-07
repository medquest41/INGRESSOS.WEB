import test from 'node:test'
import assert from 'node:assert/strict'
import {groupTicketsForPrint,orderPdfTickets,sharedPdfTicket} from '../src/utils/ticketPdfData.js'
for(const count of [1,4,5,10,15,30])test(count+' originals are grouped four per page without duplication',()=>{
 const tickets=Array.from({length:count},(_,i)=>({code:'qr-'+i})),groups=groupTicketsForPrint(tickets)
 assert.equal(groups.length,Math.ceil(count/4));assert.ok(groups.every(g=>g.length<=4));assert.deepEqual(groups.flat(),tickets);assert.equal(new Set(groups.flat().map(t=>t.code)).size,count)
})

test('only valid original tickets keep their stored number and name in a PDF',()=>{
 const ticketCodes=[
  {code:'original-10',number:10,holder:{name:'João da Luz'}},
  {code:'used-11',number:11,used:true},
  {code:'cancelled-12',number:12,status:'cancelled'},
  {code:'original-13',number:13},
 ]
 const order={id:'pedido',status:'approved',buyer:{name:'Maria de Sá'},ticketCodes}
 assert.deepEqual(orderPdfTickets(order).map(({code,number,holderName})=>[code,number,holderName]),[
  ['original-10',10,'João da Luz'],['original-13',13,'Maria de Sá'],
 ])
 for(const change of [{status:'pending'},{status:'refunded'},{paymentReview:true}]){
  assert.deepEqual(orderPdfTickets({...order,...change}),[])
 }
})

test('shared ticket export has only the details authorized by the link',()=>{
 const entry=sharedPdfTicket({code:'original-10',holderName:'João da Luz',orderId:'private',number:10})
 assert.equal(entry.code,'original-10')
 assert.equal(entry.holderName,'João da Luz')
 assert.equal(Object.hasOwn(entry,'orderId'),false)
 assert.equal(Object.hasOwn(entry,'number'),false)
})
