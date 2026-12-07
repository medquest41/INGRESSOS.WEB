import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import './TicketPdfButton.css'

export default function TicketPdfButton({ tickets, children, className = 'ghost-btn', disabled }) {
  const container = useRef(null)
  const pending = useRef(null)
  const selection = tickets.map(ticket => ticket.code).join('\u001f')
  const currentSelection = useRef(selection)
  const [busy, setBusy] = useState(false)
  const [result, setResult] = useState(null)
  const [error, setError] = useState('')
  const ready = result?.selection === selection ? result : null

  useLayoutEffect(() => { currentSelection.current = selection }, [selection])
  useEffect(() => () => { pending.current = null }, [])
  useEffect(() => {
    if (result) return () => URL.revokeObjectURL(result.url)
  }, [result])

  async function generate() {
    if (pending.current || disabled || !tickets.length) return
    const request = {}
    pending.current = request
    setBusy(true)
    setError('')

    try {
      const { createTicketsPdf } = await import('../utils/ticketPdf')
      const bytes = await createTicketsPdf(tickets)
      if (pending.current !== request || currentSelection.current !== selection) return

      const url = URL.createObjectURL(new Blob([bytes], { type: 'application/pdf' }))
      const filename = tickets.length === 1 ? 'ingresso-experiences.pdf' : 'ingressos-experiences.pdf'
      setResult({ url, filename, selection })

      // Keep real links on screen for Safari and browsers that ignore a programmatic download.
      const link = document.createElement('a')
      link.href = url
      link.download = filename
      link.hidden = true
      container.current?.append(link)
      try { link.click() } catch { /* The visible links still let the user open or download the PDF. */ }
      finally { link.remove() }
    } catch {
      if (pending.current === request) setError('Não foi possível gerar o PDF. Tente novamente.')
    } finally {
      if (pending.current === request) {
        pending.current = null
        setBusy(false)
      }
    }
  }

  return <span className="ticket-pdf-control" ref={container}>
    <button type="button" className={className} disabled={disabled || busy || !tickets.length} onClick={generate}>
      {busy ? 'Gerando PDF…' : children}
    </button>
    {error && <span role="alert" className="auth-error">{error}</span>}
    {ready && <span className="ticket-pdf-ready">
      <span role="status">PDF pronto.</span>
      <a className="ghost-btn" href={ready.url} download={ready.filename}>Baixar arquivo PDF</a>
      <a className="ghost-btn" href={ready.url} target="_blank" rel="noopener">Abrir PDF</a>
    </span>}
  </span>
}
