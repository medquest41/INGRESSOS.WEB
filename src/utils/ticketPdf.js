import { PDFDocument, PageSizes, StandardFonts, rgb } from 'pdf-lib'
import QRCode from 'qrcode'
import { groupTicketsForPrint } from './ticketPdfData.js'

const paperMargin = 32
const gap = 16
const cardWidth = (PageSizes.A4[0] - paperMargin * 2 - gap) / 2
const cardHeight = (PageSizes.A4[1] - paperMargin * 2 - gap) / 2
const ink = rgb(0.07, 0.13, 0.11)
const secondaryInk = rgb(0.28, 0.33, 0.31)
const separator = rgb(0.78, 0.81, 0.8)
const white = rgb(1, 1, 1)
const black = rgb(0, 0, 0)

function cutLine(text, width, measure) {
  if (measure(text) <= width) return text
  const characters = Array.from(text)
  while (characters.length && measure(characters.join('') + '…') > width) characters.pop()
  return characters.join('').trimEnd() + '…'
}

function wrapLabel(text, width, measure, maxLines) {
  const words = text.split(' ')
  const lines = []
  let line = words.shift()
  for (const word of words) {
    const joined = line + ' ' + word
    if (lines.length + 1 === maxLines || measure(joined) <= width) line = joined
    else {
      lines.push(cutLine(line, width, measure))
      line = word
    }
  }
  lines.push(cutLine(line, width, measure))
  return lines
}

async function drawLabel(pdf, page, value, { x, y, width, font, size, color, maxLines = 1, bold = false }) {
  const text = String(value ?? '').replace(/\s+/g, ' ').trim()
  if (!text) return y
  const lineHeight = size + 3
  try {
    font.encodeText(text)
  } catch {
    // Use the browser's fonts when the PDF standard font cannot encode a name.
    const scale = 3
    const canvas = document.createElement('canvas')
    canvas.width = Math.ceil(width * scale)
    canvas.height = Math.ceil(lineHeight * maxLines * scale)
    const context = canvas.getContext('2d')
    context.scale(scale, scale)
    context.font = `${bold ? '700' : '400'} ${size}px Arial, sans-serif`
    context.fillStyle = '#14231e'
    const lines = wrapLabel(text, width, line => context.measureText(line).width, maxLines)
    for (const [index, line] of lines.entries()) context.fillText(line, 0, size + index * lineHeight)
    const image = await pdf.embedPng(canvas.toDataURL('image/png'))
    page.drawImage(image, { x, y: y + size - canvas.height / scale, width: canvas.width / scale, height: canvas.height / scale })
    return y - lines.length * lineHeight
  }
  const lines = wrapLabel(text, width, line => font.widthOfTextAtSize(line, size), maxLines)
  for (const [index, line] of lines.entries()) page.drawText(line, { x, y: y - index * lineHeight, size, font, color })
  return y - lines.length * lineHeight
}

function drawQr(page, code, x, y, size) {
  const modules = QRCode.create(code, { errorCorrectionLevel: 'M' }).modules
  const quietZone = 4
  const step = size / (modules.size + quietZone * 2)
  page.drawRectangle({ x, y, width: size, height: size, color: white })
  for (let row = 0; row < modules.size; row++) {
    let firstBlack = null
    for (let column = 0; column <= modules.size; column++) {
      const blackModule = column < modules.size && modules.get(row, column)
      if (blackModule) firstBlack ??= column
      else if (firstBlack !== null) {
        page.drawRectangle({
          x: x + (quietZone + firstBlack) * step,
          y: y + (quietZone + modules.size - 1 - row) * step,
          width: (column - firstBlack) * step,
          height: step,
          color: black,
        })
        firstBlack = null
      }
    }
  }
}

async function drawTicket(pdf, page, ticket, x, y, fonts) {
  page.drawRectangle({ x, y, width: cardWidth, height: cardHeight, borderWidth: 0.85, borderColor: separator, color: white })
  const text = { x: x + 16, width: cardWidth - 32, color: ink }
  let baseline = y + cardHeight - 24
  baseline = await drawLabel(pdf, page, 'INGRESSOS EXPERIENCES', { ...text, y: baseline, font: fonts.bold, size: 8, color: secondaryInk })
  baseline = await drawLabel(pdf, page, ticket.eventTitle, { ...text, y: baseline - 9, font: fonts.bold, size: 15, maxLines: 2, bold: true })
  baseline = await drawLabel(pdf, page, ticket.holderName, { ...text, y: baseline - 6, font: fonts.bold, size: 11, maxLines: 2, bold: true })
  baseline = await drawLabel(pdf, page, [ticket.ticketName, ticket.batch].filter(Boolean).join(' • '), { ...text, y: baseline - 3, font: fonts.regular, size: 10, maxLines: 2 })
  baseline = await drawLabel(pdf, page, [ticket.eventDate, ticket.eventTime].filter(Boolean).join(' • '), { ...text, y: baseline, font: fonts.regular, size: 9 })
  if (ticket.number) {
    const label = `Ingresso ${ticket.number}${ticket.total >= ticket.number ? ` de ${ticket.total}` : ''}`
    await drawLabel(pdf, page, label, { ...text, y: baseline, font: fonts.regular, size: 9 })
  }

  const qrSize = 148
  drawQr(page, ticket.code, x + (cardWidth - qrSize) / 2, y + 65, qrSize)
  await drawLabel(pdf, page, ticket.code, { ...text, y: y + 45, font: fonts.mono, size: 8, maxLines: 2 })
  if (ticket.orderId) await drawLabel(pdf, page, `Pedido ${ticket.orderId}`, { ...text, y: y + 21, font: fonts.regular, size: 8, color: secondaryInk })
}

export async function createTicketsPdf(tickets) {
  const uniqueTickets = [...new Map(tickets.map(ticket => [ticket.code, ticket])).values()]
  if (!uniqueTickets.length) throw Error('Nenhum ingresso válido para gerar o PDF.')

  const pdf = await PDFDocument.create()
  pdf.setTitle('Ingressos Experiences')
  const fonts = {
    regular: await pdf.embedFont(StandardFonts.Helvetica),
    bold: await pdf.embedFont(StandardFonts.HelveticaBold),
    mono: await pdf.embedFont(StandardFonts.Courier),
  }
  for (const group of groupTicketsForPrint(uniqueTickets)) {
    const page = pdf.addPage(PageSizes.A4)
    for (const [index, ticket] of group.entries()) {
      const x = paperMargin + (index % 2) * (cardWidth + gap)
      const y = PageSizes.A4[1] - paperMargin - cardHeight - Math.floor(index / 2) * (cardHeight + gap)
      await drawTicket(pdf, page, ticket, x, y, fonts)
    }
  }
  return pdf.save()
}
