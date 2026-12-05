import {promoterPercent} from '../services/promoters'
import PromoterLinkHelp from './PromoterLinkHelp'

export function OrganizerLinkHelp({rate,label='Link para cadastrar baladas'}){
 const accepted=Number.isInteger(rate?.first_events)&&rate.first_events>0&&
  Number.isInteger(rate.first_rate_bps)&&Number.isInteger(rate.recurring_rate_bps)
 return <PromoterLinkHelp label={label}>
  <ol>
   <li>A pessoa responsável cria uma conta nova pelo seu link.</li>
   <li>Após confirmar o e-mail, ela entra e cadastra a organização da balada.</li>
   <li>A organização aparece em <strong>Organizadores indicados</strong> no seu painel.</li>
  </ol>
  {accepted&&<p>Para novas indicações, sua condição aceita é <strong>{promoterPercent(rate.first_rate_bps)}</strong> nos primeiros {rate.first_events} eventos elegíveis de cada organização e <strong>{promoterPercent(rate.recurring_rate_bps)}</strong> a partir do {rate.first_events+1}º.</p>}
  <p>A comissão é calculada sobre a taxa líquida recebida pela plataforma depois que o evento elegível acontece e a apuração financeira é concluída.</p>
 </PromoterLinkHelp>
}
