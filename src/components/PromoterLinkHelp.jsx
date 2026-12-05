import { Ellipsis } from 'lucide-react'
import './PromoterLinkHelp.css'

export default function PromoterLinkHelp({ label, children }) {
  return <details className="promoter-link-help">
    <summary aria-label={`Como funciona o ${label.toLocaleLowerCase('pt-BR')}`}>
      <strong>{label}</strong>
      <span className="promoter-link-help-dots" aria-hidden="true"><Ellipsis size={21}/></span>
    </summary>
    <div className="promoter-link-help-content">{children}</div>
  </details>
}
