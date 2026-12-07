import { readFile } from 'node:fs/promises'
import { devices } from '@playwright/test'
import { PDFDocument } from 'pdf-lib'
import { test, expect } from './support/offline-network.js'

async function openTickets(page,count){
 await page.goto('/tests/fixtures/support-preview.html?count='+count)
 await page.getByText('Mostrar pedidos',{exact:true}).click()
 await page.getByText('Detalhes do pedido',{exact:true}).click()
 await page.getByRole('button',{name:'Ver ingressos / baixar PDF ('+count+')',exact:true}).click()
 return page.getByRole('dialog',{name:'Ingressos já emitidos'})
}

async function checkDownload(download,testInfo){
 expect(download.suggestedFilename()).toMatch(/\.pdf$/i)
 const path=testInfo.outputPath(download.suggestedFilename())
 await download.saveAs(path)
 const bytes=await readFile(path)
 expect(bytes.subarray(0,5).toString()).toBe('%PDF-')
 return PDFDocument.load(bytes)
}

for(const count of [1,4,5,10,15,30])test('PDF downloads with four originals per page; count '+count,async({page},testInfo)=>{
 const dialog=await openTickets(page,count)
 const cards=dialog.locator('.my-ticket')
 await expect(cards).toHaveCount(count)
 const codes=await cards.evaluateAll(tickets=>tickets.map(ticket=>ticket.dataset.code))
 expect(new Set(codes).size).toBe(count)

 const downloading=page.waitForEvent('download')
 await dialog.getByRole('button',{name:'PDF de todos os ingressos válidos (4 por página)',exact:true}).click()
 const pdf=await checkDownload(await downloading,testInfo)
 expect(pdf.getPageCount()).toBe(Math.ceil(count/4))
 await expect(dialog.getByRole('link',{name:'Abrir PDF',exact:true})).toHaveAttribute('href',/^blob:/)
 expect(await cards.evaluateAll(tickets=>tickets.map(ticket=>ticket.dataset.code))).toEqual(codes)
})

test.describe('iPhone viewport',()=>{
 const iphone=devices['iPhone 13']
 test.use({
  viewport:iphone.viewport,deviceScaleFactor:iphone.deviceScaleFactor,userAgent:iphone.userAgent,
  isMobile:iphone.isMobile,hasTouch:iphone.hasTouch,
 })

 test('single ticket downloads and the visible fallback opens the same PDF',async({page},testInfo)=>{
  const dialog=await openTickets(page,5)
  const downloading=page.waitForEvent('download')
  await dialog.locator('.my-ticket').nth(4).getByRole('button',{name:'PDF deste ingresso',exact:true}).tap()
  const download=await downloading
  const pdf=await checkDownload(download,testInfo)
  expect(pdf.getPageCount()).toBe(1)

  const fallback=dialog.getByRole('link',{name:'Abrir PDF',exact:true})
  await expect(fallback).toBeVisible()
  await expect(fallback).toHaveAttribute('href',/^blob:/)
  const opened=await fallback.evaluate(async link=>{
   const response=await fetch(link.href)
   return {type:response.headers.get('content-type'),bytes:Array.from(new Uint8Array(await response.arrayBuffer()))}
  })
  expect(opened.type).toBe('application/pdf')
  expect(Buffer.from(opened.bytes).equals(await readFile(testInfo.outputPath(download.suggestedFilename())))).toBe(true)
 })

 test('batch button downloads all tickets with a touch on the iPhone viewport',async({page},testInfo)=>{
  const dialog=await openTickets(page,5)
  const downloading=page.waitForEvent('download')
  await dialog.getByRole('button',{name:'PDF de todos os ingressos válidos (4 por página)',exact:true}).tap()
  expect((await checkDownload(await downloading,testInfo)).getPageCount()).toBe(2)
  await expect(dialog.getByRole('link',{name:'Abrir PDF',exact:true})).toBeVisible()
 })

 test('iPhone viewport can download from the visible link if automatic download is ignored',async({page},testInfo)=>{
  await page.addInitScript(()=>{
   const click=HTMLAnchorElement.prototype.click
   HTMLAnchorElement.prototype.click=function(){
    if(this.hidden&&this.hasAttribute('download'))return
    click.call(this)
   }
  })
  const dialog=await openTickets(page,5)
  await dialog.getByRole('button',{name:'PDF de todos os ingressos válidos (4 por página)',exact:true}).tap()
  await expect(dialog.getByRole('status').filter({hasText:'PDF pronto.'})).toBeVisible()
  const downloading=page.waitForEvent('download')
  await dialog.getByRole('link',{name:'Baixar arquivo PDF',exact:true}).tap()
  expect((await checkDownload(await downloading,testInfo)).getPageCount()).toBe(2)
 })
})
