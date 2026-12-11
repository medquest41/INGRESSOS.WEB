import test from 'node:test'
import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
test('real event offers tickets before attractions and the venue map',async()=>{
 const source=await readFile(new URL('../src/pages/Evento.jsx',import.meta.url),'utf8')
 assert.ok(source.indexOf('<section className="ticket-section"')<source.indexOf('<AttractionList'))
 assert.ok(source.indexOf('<AttractionList')<source.indexOf('<EventSeating'))
})
test('real checkout includes selected-unit review before buyer form',async()=>{
 const source=await readFile(new URL('../src/pages/Checkout.jsx',import.meta.url),'utf8')
 assert.ok(source.indexOf('<CheckoutSeating')<source.indexOf('<form ref={buyerForm}'))
})
