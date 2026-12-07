import {test,expect} from './support/offline-network.js'
import {readFile} from 'node:fs/promises'
import {PDFDocument} from 'pdf-lib'

async function checkDownload(page,button,expectedPages){
 const downloading=page.waitForEvent('download')
 await button.click()
 const download=await downloading
 expect(download.suggestedFilename()).toMatch(/\.pdf$/i)
 const pdf=await PDFDocument.load(await readFile(await download.path()))
 expect(pdf.getPageCount()).toBe(expectedPages)
}

for(const width of [390,1280])test('admin downloads original tickets and addresses buyer WhatsApp '+width,async({page})=>{
 await page.setViewportSize({width,height:900})
 const rpc=[];await page.route('https://camarotes-test.supabase.co/**',async route=>{rpc.push({path:new URL(route.request().url()).pathname,body:route.request().postDataJSON()});await route.fulfill({status:200,contentType:'application/json',body:JSON.stringify('a'.repeat(64))})})
 let whatsapp='';await page.route('https://wa.me/**',async route=>{whatsapp=route.request().url();await route.fulfill({status:200,contentType:'text/html',body:'WhatsApp de teste — nenhuma mensagem enviada'})})
 await page.goto('/tests/fixtures/support-preview.html')
 await page.getByText('Mostrar pedidos',{exact:true}).click();await page.getByText('Detalhes do pedido',{exact:true}).click()
 await page.getByRole('button',{name:'Ver ingressos / baixar PDF (10)',exact:true}).click()
 const dialog=page.getByRole('dialog');await expect(dialog).toBeVisible();await expect(dialog.locator('.my-ticket')).toHaveCount(10)
 const codes=await dialog.locator('.my-ticket').evaluateAll(cards=>cards.map(c=>c.dataset.code));expect(new Set(codes).size).toBe(10);expect(codes[0]).toBe('00000000-0000-4000-8000-000000000001')
 await page.evaluate(()=>{window.print=()=>{document.body.dataset.printCalled='true'}})
 await checkDownload(page,dialog.getByRole('button',{name:'PDF de todos os ingressos válidos (4 por página)',exact:true}),3)
 await checkDownload(page,dialog.getByRole('button',{name:'PDF deste ingresso',exact:true}).first(),1)
 await expect(page.locator('body')).not.toHaveAttribute('data-print-called','true')
 expect(rpc).toHaveLength(0)
 await page.screenshot({path:'test-results-support/ingressos-originais-'+width+'.png'})
 await page.getByRole('button',{name:'Fechar',exact:true}).click();await page.getByRole('button',{name:'Enviar pelo WhatsApp do comprador',exact:true}).click()
 await expect.poll(()=>whatsapp).toContain('https://wa.me/5545999999999?')
 expect(rpc).toHaveLength(10);expect(rpc.every(r=>r.path.endsWith('/create_admin_ticket_share'))).toBe(true);expect(rpc[0].body.ticket_code).toBe(codes[0])
 expect(decodeURIComponent(whatsapp)).toContain('Ingresso 10 de 10:')
})
