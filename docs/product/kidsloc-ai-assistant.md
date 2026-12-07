# Assistente de IA KidsLoc

O assistente é executado em uma Supabase Edge Function e nunca expõe a chave do provedor no navegador.

## Configuração

Configure os seguintes segredos no projeto Supabase:

- `KIDSLOC_AI_API_KEY`: chave privada do provedor compatível com a API Chat Completions.
- `KIDSLOC_AI_API_URL` (opcional): endpoint Chat Completions do provedor. Padrão: `https://api.openai.com/v1/chat/completions`.
- `KIDSLOC_AI_MODEL` (opcional): modelo a utilizar. Padrão: `gpt-4o-mini`.

Exemplo de configuração pelo Supabase CLI:

```bash
supabase secrets set KIDSLOC_AI_API_KEY="SUA_CHAVE"
supabase secrets set KIDSLOC_AI_MODEL="gpt-4o-mini"
```

A chave é configurada somente no servidor. Não crie variável `NEXT_PUBLIC_*` para essa credencial.

## Segurança e privacidade

- A função exige sessão válida, vínculo de administrador com a empresa e assinatura Premium ativa.
- Consultas aos dados da empresa usam o JWT do usuário, respeitando RLS.
- O resumo enviado ao provedor contém apenas indicadores agregados de receita/despesas, locações, orçamentos, equipamentos e manutenções.
- Não são enviados nomes, telefones, e-mails, endereços ou identificadores de clientes.
- A pergunta e a resposta não são gravadas em tabelas do KidsLoc.
- A resposta é uma sugestão gerencial e deve ser conferida antes de decisões financeiras ou operacionais.

## Custos e ativação

O uso da IA pode gerar cobrança pelo provedor escolhido. A funcionalidade de indicadores e recomendações determinísticas continua disponível sem a chave. Sem `KIDSLOC_AI_API_KEY`, o assistente informa que ainda precisa ser configurado e não envia dados a terceiros.
