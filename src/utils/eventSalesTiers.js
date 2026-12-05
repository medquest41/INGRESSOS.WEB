export function parseEventSalesPercent(value) {
  const text = String(value ?? '').trim().replace(',', '.')
  if (!/^\d+(?:\.\d{1,2})?$/.test(text)) throw Error('Informe uma porcentagem com até duas casas decimais.')
  const [whole, fraction = ''] = text.split('.')
  const bps = Number(whole) * 100 + Number(fraction.padEnd(2, '0'))
  if (!Number.isSafeInteger(bps) || bps < 1 || bps > 10000) throw Error('A porcentagem deve ser maior que zero e de até 100%.')
  return bps
}

export function validateEventSalesTiers(rows, baseBps) {
  let lastUnits = 0
  let lastRate = baseBps
  return rows.map((row, index) => {
    const text = String(row.units ?? '').trim()
    const units = Number(text)
    const rateBps = parseEventSalesPercent(row.rate)
    if (!/^\d+$/.test(text) || !Number.isSafeInteger(units) || units <= lastUnits || units > 2147483647) {
      throw Error(`A quantidade da faixa ${index + 1} deve ser inteira, positiva e maior que a faixa anterior.`)
    }
    if (rateBps <= lastRate) throw Error(`A porcentagem da faixa ${index + 1} precisa ser maior que a anterior.`)
    lastUnits = units
    lastRate = rateBps
    return { units, rateBps }
  })
}

const commissionTierLine = /^(\d+)(?:[ \t]+(?:ingressos?|unidades?))?(?:\s*[-–—=;:|,]\s*|\s+)\+?(\d+(?:[.,]\d{1,2})?)\s*(?:%|p\.?\s*p\.?)?(?:[;|\t]\s*(.+))?$/i

export function parseCommissionTierText(text, mode = 'tiers') {
  return text.split(/\r\n?|\n/).flatMap((line, index) => {
    if (!line.trim()) return []
    const fields = line.trim().match(commissionTierLine)
    if (!fields || (fields[3] && mode !== 'goals')) {
      throw Error(`Confira a linha ${index + 1}. Informe a quantidade e o percentual no formato do exemplo.`)
    }
    const [, units, rate, label] = fields
    return [{ units, rate: rate.replace('.', ','), ...(label ? { label: label.trim() } : {}) }]
  })
}

export function formatCommissionTierText(rows, mode = 'tiers') {
  const suffix = mode === 'goals' ? ' p.p.' : '%'
  return rows.map(({ units, rate, label }) => {
    const columns = [String(units).trim(), String(rate).trim().replace('.', ',') + suffix]
    if (mode === 'goals' && label?.trim()) columns.push(label.trim().replace(/\r\n?|\n/g, ' '))
    return columns.join('\t')
  }).join('\n')
}
