# Auditoria de prontidão comercial — KidsLoc
**Data:** 11/12/2026  
**Projeto Supabase:** `wfwohnssvftegnhwdzmt`  
**Repositório:** `vbf1/kidsloc-app`

## Resultado executivo

O KidsLoc está publicado e pode ser apresentado em uma demonstração controlada, mas **não recomendo uso comercial amplo** antes de corrigir as lacunas de proteção de estoque e recebimentos encontradas no banco de produção. O histórico de migrations também precisa ser reconciliado de forma segura.

Esta auditoria foi somente de leitura. Nenhuma migration foi aplicada, nenhum dado foi alterado e nenhum histórico remoto foi reparado.

## Verificações positivas

- O projeto Supabase está ativo e saudável.
- O deploy do GitHub Pages associado ao commit `7e127263` terminou com sucesso (workflow run `48713879755`).
- A PR #202, que adiciona a verificação gratuita de senhas comprometidas no cadastro e na redefinição de senha web, foi mesclada após os checks passarem.
- O CI de banco já executou com sucesso `supabase db reset`, E2E de Auth/onboarding e pgTAP (73 verificações nos testes registrados).
- A revisão estática de Edge Functions encontrou validações próprias de sessão, associação empresarial ou token nas rotas examinadas. Isso não equivale a pentest.
- Os buckets de Storage examinados são privados e têm limites de tamanho/tipo configurados.
- Os principais RPCs de orçamento examinados no banco têm verificações de associação e permissão de módulo; suas definições foram comparadas com os arquivos locais.

## Bloqueador: divergência do histórico de migrations

A comparação entre o ledger remoto e a pasta local encontrou:

- **131 entradas** no ledger remoto.
- **134 arquivos** em `supabase/migrations`.
- **25 entradas remotas** com versão diferente do timestamp do arquivo local de mesmo nome.
- **4 arquivos locais** cujos timestamps não aparecem no ledger remoto:
  - `20261206170000_index_customer_portal_token_foreign_keys.sql`
  - `20261206180000_enforce_payment_transaction_balance.sql`
  - `20261206190000_fix_peak_simultaneous_rental_stock.sql`
  - `20261206200000_atomic_rental_deposit_save.sql`
- Cinco entradas remotas usam nomes com timestamp embutido, embora o arquivo local correspondente use apenas o slug.
- A migration `security_hardening_contracts_and_permissions` aparece duas vezes no ledger remoto, nos IDs `20261207164209` e `20261209142031`. O SQL armazenado nas duas entradas foi comparado e é idêntico; há apenas um arquivo local correspondente.

Algumas diferenças textuais inicialmente encontradas foram verificadas contra o schema atual e se mostraram equivalentes: os RPCs de permissões e o snapshot de orçamento têm corpos equivalentes; a coluna/índice de templates existe; notificações e seus índices/policies/publication existem; e os quatro triggers de `updated_at` esperados estão presentes. Portanto, não se deve tratar toda diferença de versão/formatação como ausência de funcionalidade.

### Três migrations locais com efeitos importantes ausentes em produção

1. **Proteção de saldo de recebimentos** — o arquivo `20261206180000_enforce_payment_transaction_balance.sql` não tem entrada no ledger. A função e o trigger `enforce_payment_transaction_balance` não existem no banco. Ao mesmo tempo, `authenticated` tem grant de INSERT em `payments` e há policies para inserção por administradores/equipe com permissão financeira. Isso deixa a proteção de saldo do trigger ausente para gravações diretas via Data API.
2. **Validação de estoque no banco** — o arquivo `20261206190000_fix_peak_simultaneous_rental_stock.sql` não tem entrada no ledger. As funções `max_reserved_quantity`, `enforce_rental_item_stock_limit` e `enforce_rental_stock_limit_before_update`, e seus triggers, não existem no banco. O RPC atual de criação/edição ainda usa a consulta agregada antiga; `authenticated` também tem grant de INSERT/UPDATE em `rental_items` sob policies. Assim, gravações diretas não recebem a validação adicional de estoque prevista no arquivo local.
3. **Salvamento atômico do sinal** — o arquivo `20261206200000_atomic_rental_deposit_save.sql` não tem entrada no ledger e os RPCs `create_rental_with_items_and_deposit` e `update_rental_with_items_and_deposit` não existem em produção. O frontend web tem fallback explícito para o caso `PGRST202`: salva/atualiza a locação pelo RPC antigo e depois grava o sinal separadamente. Isso mantém compatibilidade, mas não oferece atomicidade e pode deixar a locação salva sem o sinal se a segunda chamada falhar.
4. **Índices de tokens de portal** — o arquivo `20261206170000_index_customer_portal_token_foreign_keys.sql` não está no ledger pelo mesmo timestamp, mas os índices equivalentes para `company_id` e `created_by` existem com nomes diferentes, criados pela migration posterior de índices. Esse efeito está presente.

**Ação segura:** não executar `supabase db push`, `migration repair`, renomeação em massa ou aplicação manual de SQL. Primeiro preparar migrations corretivas idempotentes e revisáveis, testar em ambiente isolado e verificar os grants/policies que precisam continuar funcionando. A correção de produção só deve ocorrer com plano de rollout e backup confirmado.

## Segurança e configuração

- O Supabase Advisor não apresentou problemas de saúde do projeto na consulta realizada.
- Permanecem avisos de segurança que exigem classificação: funções `SECURITY DEFINER`, tabelas com RLS sem policies e proteção nativa contra senhas vazadas desativada. Parte das tabelas sem policies não concede acesso direto a `anon` ou `authenticated`; não remover policies nem grants sem verificar o modelo de acesso.
- As funções privilegiadas examinadas usam `search_path` vazio. A revisão foi amostral, não uma inspeção individual completa de todas as funções.
- A configuração de SMTP/e-mail de produção não foi confirmada nesta auditoria.
- A proteção HIBP da PR #202 cobre os fluxos web de cadastro e redefinição; não cobre o app Flutter, chamadas diretas à API Auth nem senhas existentes. Ela não substitui a proteção nativa do Supabase.

## Testes ainda necessários antes de vender amplamente

1. Corrigir as três lacunas de banco descritas acima e validar com pgTAP/E2E, sem alterar dados existentes.
2. Reconciliar o ledger de migrations e os arquivos locais sem renomeação ou reparo às cegas.
3. Confirmar SMTP, remetente, confirmação de e-mail, recuperação de senha e entrega real das mensagens.
4. Fazer teste visual em navegador real, em celular e desktop; o deploy foi confirmado, mas a inspeção visual real não foi concluída.
5. Fazer roteiro de ponta a ponta com conta de demonstração: cadastro, empresa, equipe/permissões, clientes, catálogo, agenda/reserva, orçamento, contrato/assinatura, recibo e financeiro.
6. Testar separação entre empresas e permissões de funcionário com contas de teste distintas.
7. Validar os fluxos Flutter/Android separadamente; a proteção HIBP adicionada recentemente é somente web.
8. Preparar dados fictícios e um roteiro de demonstração, sem usar dados reais de clientes.

## Decisão desta auditoria

- **Demonstração comercial sem gravar dados reais:** pode ser feita, deixando claro que é uma versão em validação.
- **Piloto com locações/recebimentos reais:** não recomendado até corrigir e testar as lacunas de proteção de estoque e saldo.
- **Lançamento comercial amplo:** não recomendado ainda.

Nenhuma alteração foi feita no banco de produção durante esta auditoria.
