import { useId, useState } from 'react'
import { ClipboardPaste, Copy } from 'lucide-react'
import { formatCommissionTierText, parseCommissionTierText } from '../utils/eventSalesTiers'
import './CommissionTierClipboard.css'

export default function CommissionTierClipboard({ rows, onApply, validate, disabled, mode = 'tiers', example }) {
  const [editor, setEditor] = useState(null)
  const [feedback, setFeedback] = useState(null)
  const hintId = useId()
  const goals = mode === 'goals'
  const noun = goals ? 'metas' : 'faixas'
  const sample = example ?? (goals ? '15; 2; Prata\n50; 5; Ouro' : '30; 15%\n50; 20%')

  async function copyRows() {
    setFeedback(null)
    try {
      validate(rows)
    } catch (error) {
      setFeedback({ error: true, message: error.message })
      return
    }
    const text = formatCommissionTierText(rows, mode)
    try {
      await navigator.clipboard.writeText(text)
      setFeedback({ message: `Todas as ${noun} foram copiadas.` })
    } catch {
      setEditor(text)
      setFeedback({ message: `Selecione e copie as ${noun} no campo abaixo.` })
    }
  }

  function applyRows() {
    try {
      const parsed = parseCommissionTierText(editor, mode)
      validate(parsed)
      onApply(parsed)
      setEditor(null)
      setFeedback({ message: 'Lista aplicada ao formulário. Confira os valores antes de salvar.' })
    } catch (error) {
      setFeedback({ error: true, message: error.message })
    }
  }

  return <div className="commission-tier-clipboard">
    <div className="event-sales-tier-actions">
      <button type="button" className="ghost-btn" onClick={copyRows} disabled={disabled || !rows.length}>
        <Copy size={16} aria-hidden="true"/> Copiar {noun}
      </button>
      <button type="button" className="ghost-btn" onClick={() => { setEditor(''); setFeedback(null) }} disabled={disabled}>
        <ClipboardPaste size={16} aria-hidden="true"/> Colar {noun}
      </button>
    </div>
    {feedback && <p className={feedback.error ? 'auth-error' : undefined} role={feedback.error ? 'alert' : 'status'}>{feedback.message}</p>}
    {editor !== null && <div className="commission-tier-clipboard-editor">
      <label>
        {goals ? 'Cole as metas' : 'Cole as faixas'}
        <textarea rows={4} autoFocus spellCheck={false} aria-describedby={hintId}
          placeholder={sample}
          value={editor} disabled={disabled} onChange={event => { setEditor(event.target.value); setFeedback(null) }}/>
      </label>
      <p id={hintId}>{goals
        ? 'Uma meta por linha com quantidade, bônus em pontos percentuais e nome opcional.'
        : 'Uma faixa por linha com quantidade e percentual.'} Exemplo <code>{sample.split('\n')[0]}</code>.
        {' '}Aplicar substitui as linhas desta lista no formulário.</p>
      <div className="event-sales-tier-actions">
        <button type="button" className="primary-small" onClick={applyRows} disabled={disabled || !editor.trim()}>Aplicar {noun}</button>
        <button type="button" className="ghost-btn" disabled={disabled} onClick={() => { setEditor(null); setFeedback(null) }}>Fechar campo</button>
      </div>
    </div>}
  </div>
}
