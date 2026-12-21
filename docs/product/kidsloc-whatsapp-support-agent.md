# Assistente técnico KidsLoc pelo WhatsApp

## Estado desta entrega

Esta branch cria a base segura de entrada do WhatsApp e o controle de limites. Ela **não está ativada em produção** e ainda não executa correções de código por conta própria.

O que já está preparado:
- Webhook GET para verificação da Meta e POST com validação HMAC SHA-256 de `X-Hub-Signature-256`.
- Lista de telefones autorizados para comandos administrativos.
- Registro idempotente de mensagens recebidas, com retenção planejada de 90 dias.
- Comandos `!ajuda`, `!status`, `!pausar`, `!retomar`, `!ultimas` e `!ver +55DDDNUMERO`.
- Trava atômica de solicitações de IA no banco, com início desativado e limite mensal igual a zero.
- Trava conservadora de 800 respostas enviadas pelo bot por mês. A intenção é deixar uma margem abaixo da franquia mensal de mensagens de serviço da Meta.
- Mensagens de clientes são armazenadas para consulta do administrador, mas não recebem resposta automática nesta primeira etapa.

## Limites importantes: custo zero

O sistema fecha por padrão: sem configuração, não chama nenhum serviço de IA.

A contagem `monthly_free_ai_requests` é uma **cota local de solicitações**, não uma leitura automática do saldo financeiro do provedor. Não existe uma API universal para consultar os créditos gratuitos de todos os provedores. Antes de habilitar o agente, o administrador precisa:
1. escolher um provedor/modelo com faixa gratuita válida para sua conta;
2. confirmar que o projeto do provedor não está habilitado para faturamento pago ou configurar um limite financeiro rígido no próprio provedor;
3. configurar `KIDSLOC_AI_MONTHLY_FREE_REQUESTS` para um valor menor ou igual à cota gratuita restante;
4. apontar `KIDSLOC_AI_AGENT_URL` para um agente que use somente esse provedor gratuito e validar seu comportamento.

O bloqueio local impede novas chamadas depois do número de solicitações configurado, mas não consegue provar que uma solicitação individual é gratuita no provedor. Se o provedor tiver faturamento ativo, uma cota local em número de chamadas, sozinha, não garante custo zero.

A Meta informa atualmente uma franquia de 1.000 mensagens de serviço entregues por mês para cada número empresarial; a partir da 1.001ª, as mensagens de serviço podem ser cobradas. Mensagens recebidas do usuário para a empresa não são cobradas pela Meta. Esta integração limita as respostas que ela própria tenta enviar a 800 por mês, contando também falhas, para manter uma margem de segurança. A franquia é compartilhada por todos os sistemas que enviam pelo mesmo número; por isso, a trava não consegue garantir custo zero se outras integrações ou atendentes enviarem mensagens pelo mesmo número sem compartilhar a contagem. Use um número dedicado ou contabilize todas as saídas. Mensagens do Meta Business Agent têm cobrança separada e não usam essa franquia; este projeto pretende usar mensagens de serviço comuns da Cloud API. Consulte a [tabela oficial de preços da Meta](https://developers.facebook.com/documentation/business-messaging/whatsapp/pricing) antes de ativar.

## Pré-requisitos de WhatsApp e coexistência

A intenção é manter o mesmo número no WhatsApp Business App e conectá-lo à WhatsApp Cloud API pelo fluxo oficial de Coexistência. Isso depende da elegibilidade confirmada pela Meta e de um fluxo de Embedded Signup oferecido por um parceiro/Tech Provider compatível. A simples criação de um app no Meta for Developers ou o cadastro comum de um número na Cloud API não garante coexistência.

A função agora reconhece os eventos `messages` (mensagens dos clientes) e `smb_message_echoes` (respostas enviadas pela equipe no WhatsApp Business App), para manter a conversa sincronizada no histórico. Na inscrição do webhook, os campos `messages` e `smb_message_echoes` precisam estar habilitados pelo fluxo de coexistência. A função ainda não implementa o Embedded Signup; essa etapa de onboarding precisa ser feita por um fluxo Meta/partner compatível.

Não remova nem desregistre o número do WhatsApp Business App e não conclua um cadastro comum que peça para migrar o número para API exclusiva. Primeiro confirme a elegibilidade e o fluxo de coexistência. O histórico antigo só ficará disponível na integração se o processo de onboarding oferecer e concluir a sincronização de histórico; não presuma que todas as conversas antigas serão importadas.

O webhook recebe apenas eventos encaminhados pela Meta depois da conexão. Ele não consegue abrir arbitrariamente o WhatsApp pessoal do administrador nem ler mensagens de outros números.

## Variáveis secretas da Edge Function

Configure no projeto Supabase, nunca no frontend:

- `WHATSAPP_VERIFY_TOKEN`: segredo aleatório escolhido por nós para o handshake GET.
- `WHATSAPP_APP_SECRET`: App Secret da aplicação Meta, usado para validar a assinatura de cada POST.
- `WHATSAPP_ACCESS_TOKEN`: token de acesso da Cloud API.
- `WHATSAPP_PHONE_NUMBER_ID`: ID do número empresarial na Cloud API.
- `WHATSAPP_GRAPH_API_VERSION`: versão Graph API suportada pela aplicação Meta (não usar valor presumido; confirmar no painel/documentação Meta).
- `KIDSLOC_SUPPORT_ADMIN_PHONES`: telefones autorizados, separados por vírgula, em formato internacional somente com dígitos, por exemplo `55DDDNUMERO`.
- `KIDSLOC_AI_AGENT_URL`: endpoint privado do agente técnico. Deixar ausente até o agente ser implementado e testado.
- `KIDSLOC_AI_AGENT_SECRET`: segredo compartilhado entre o webhook e o agente.
- `KIDSLOC_AI_MONTHLY_FREE_REQUESTS`: número máximo de solicitações gratuitas que será habilitado no mês. Deixar ausente/zero até confirmar a franquia real do provedor.

`SUPABASE_URL` e `SUPABASE_SERVICE_ROLE_KEY` são variáveis gerenciadas pela infraestrutura Supabase da Edge Function. Nunca colocar a service role key em código cliente.

## Implantação

1. Revisar e aplicar a migration `20261209160000_kidsloc_whatsapp_assistant_foundation.sql`.
2. Configurar os secrets acima no Supabase.
3. Implantar a função com verificação JWT desativada apenas para este webhook público, pois a autenticação é feita pelo handshake e pela assinatura HMAC da Meta:

   ```bash
   supabase functions deploy kidsloc-whatsapp-assistant --no-verify-jwt
   ```

4. Cadastrar a URL HTTPS da função no painel Meta e informar o mesmo `WHATSAPP_VERIFY_TOKEN`.
5. Inscrever o webhook no campo `messages`.
6. Testar a assinatura, a deduplicação, o armazenamento, os comandos administrativos e as travas antes de ativar o agente.

## Comandos administrativos

- `!ajuda`
- `!status`
- `!pausar`
- `!retomar`
- `!ultimas`
- `!ver +55DDDNUMERO`

`!retomar` só habilita o processamento se o endpoint do agente, o segredo e uma cota mensal positiva estiverem configurados. A função consome uma unidade antes de chamar o agente; falhas também contam como tentativa, para evitar repetição ilimitada e gasto inesperado.

## Próximas etapas obrigatórias antes de uso real

1. Implementar o worker do agente técnico com provedor gratuito explicitamente escolhido e sem fallback pago.
2. Criar fluxo de aprovação humana para qualquer alteração de código, migration ou deploy.
3. Associar os telefones dos clientes às empresas KidsLoc sem expor dados entre empresas.
4. Implementar suporte a áudio/imagem com consentimento e limites de tamanho, se necessário.
5. Agendar a limpeza dos registros expirados chamando `public.purge_expired_kidsloc_whatsapp_messages()`.
6. Executar testes de integração com número de teste da Meta e validar os limites reais de cobrança antes de produção.
