# Conversions API da Meta no Render

O site de Ingressos usa um Static Site no Render. O envio de conversões pelo servidor fica em um serviço Node separado e opcional, na mesma conta. O serviço usa a sessão do comprador e consulta somente o pedido dele no Supabase.

## Configuração do serviço opcional

Crie um **Web Service** Node conectado ao mesmo repositório e mantenha o Static Site existente. Confira o plano do novo serviço no painel Render antes de confirmar. Use a raiz do repositório, Node 22 ou superior, comando de build `node --check server/meta-capi.mjs`, comando inicial `node server/meta-capi.mjs` e verificação de saúde em `/healthz`.

Configure as variáveis no painel do **Web Service**.

| Variável | Valor |
| --- | --- |
| `META_PIXEL_ID` | `1728816955462161` |
| `META_CAPI_ACCESS_TOKEN` | Token da fonte de dados gerado no Gerenciador de Eventos da Meta. Cadastre-o como segredo no Render. |
| `META_CAPI_ALLOWED_ORIGINS` | `https://ingressos-experiences.onrender.com`. Acrescente outros domínios oficiais separados por vírgula, sem barra final. |
| `SUPABASE_URL` | `https://oavpsfcosidlvoinbjst.supabase.co` |
| `SUPABASE_PUBLISHABLE_KEY` | Chave pública do projeto. A opção legada é a chave `anon` do mesmo projeto. |
| `META_GRAPH_API_VERSION` | Opcional. O serviço usa `v23.0` por padrão. |

Quando `/healthz` responder, configure apenas a URL pública do serviço no **Static Site** em `VITE_META_CAPI_URL`, por exemplo `https://ingressos-conversoes.onrender.com/meta/conversions`. Recompile o Static Site para carregar essa URL. O token fica no Web Service. A opção pode ser desligada removendo a URL pública da configuração do Static Site e republicando.

## Regra de envio

O serviço recebe apenas requisições do domínio oficial com sessão verificada, opt-in de marketing e pelo menos um identificador válido do Pixel. Compara o pedido aprovado com o registro do pagamento Mercado Pago em reais e usa a data da aprovação registrada no Supabase. Configure o serviço para o projeto com pagamentos de produção. A entrega pelo servidor vale por 24 horas a partir da confirmação, prazo que limita reenvios. A Meta recebe o mesmo identificador de evento pelo navegador e pelo servidor para deduplicar.

O evento contém valor, moeda, ID do pedido, quantidade, ID do ingresso, a página pública de confirmação, os identificadores de publicidade autorizados e a identificação técnica do navegador. CPF, e-mail, telefone, nome, endereço IP e a URL privada do pedido ficam fora do envio.

Os testes locais usam respostas simuladas do Supabase e da Meta. O comando `node --test tests/meta-capi.test.js` valida autorização, consentimento, confirmação de pagamento e reenvio com o mesmo identificador sem registrar uma conversão real.
