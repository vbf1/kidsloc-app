# Assistente KidsLoc

O Assistente KidsLoc analisa indicadores operacionais e financeiros registrados na própria empresa e apresenta respostas automáticas por assunto. A implementação atual é determinística: **não usa um modelo generativo externo, não chama APIs pagas e não exige chave de API**.

## Assuntos disponíveis

- Financeiro: receitas recebidas, despesas pagas e resultado registrado no mês atual.
- Equipamentos: itens mais alugados por quantidade e itens sem locações registradas nos últimos 90 dias.
- Orçamentos: quantidade e valor total dos orçamentos enviados em aberto.
- Manutenção: registros abertos ou em andamento.
- Locações: volume dos últimos 90 dias e quantidade com início aos sábados.

As respostas são limitadas aos indicadores e categorias implementados. Perguntas fora desses assuntos recebem um resumo geral. O resultado financeiro é gerencial e não substitui a contabilidade; custos que não foram lançados no KidsLoc não entram no cálculo.

## Segurança e privacidade

- A função valida a sessão do usuário, exige vínculo como administrador da empresa e assinatura Premium ativa.
- As consultas usam o JWT do usuário e respeitam as políticas RLS do Supabase.
- As consultas são filtradas pelo identificador da empresa.
- Não são enviados dados para provedores externos.
- A pergunta e a resposta não são gravadas em tabelas do KidsLoc.

## Custos

O assistente não depende de `KIDSLOC_AI_API_KEY`, `KIDSLOC_AI_API_URL` ou `KIDSLOC_AI_MODEL`. Não há cobrança por tokens ou por chamadas a um provedor externo. A funcionalidade depende apenas da infraestrutura já utilizada pelo KidsLoc e do acesso ao Plano Premium.
