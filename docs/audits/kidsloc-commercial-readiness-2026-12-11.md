# Auditoria de prontidão comercial — KidsLoc
**Data:** 11/12/2026  
**Projeto Supabase:** `wfwohnssvftegnhwdzmt`  
**Repositório:** `vbf1/kidsloc-app`

## Resultado executivo

O KidsLoc está publicado e pode ser apresentado em uma demonstração controlada. Ainda não recomendo abertura comercial ampla nem onboarding de novas empresas até resolver o histórico divergente de migrations e concluir os testes operacionais/visuais.

Esta auditoria foi somente de leitura. Nenhuma migration foi aplicada, nenhum dado foi alterado e nenhum histórico remoto foi reparado.

## Verificações positivas

- O projeto Supabase está ativo e saudável.
- O deploy do GitHub Pages associado ao commit `7e127263` terminou com sucesso (workflow run `48713879755`).
- A PR #202, que adiciona a verificação gratuita de senhas comprometidas no cadastro e na redefinição de senha web, foi mesclada após os checks passarem.
- O CI de banco já executou com sucesso `supabase db reset`, E2E de Auth/onboarding e pgTAP (73 verificações nos testes registrados).
- A revisão estática de Edge Functions encontrou validações próprias de sessão, associação empresarial ou token nas rotas examinadas. Isso não equivale a pentest.
- Os buckets de Storage examinados são privados e têm limites de tamanho/tipo configurados.
- A revisão anterior dos privilégios não encontrou grants diretos de `anon`/`authenticated` nas tabelas RLS sem policies que foram examinadas.

## Bloqueador: divergência do histórico de migrations

A comparação entre o ledger remoto e a pasta local encontrou:

- **131 entradas** no ledger remoto.
- **134 arquivos** em `supabase/migrations`.
- **25 entradas remotas** com versão diferente do timestamp do arquivo local de mesmo nome.
- **4 arquivos locais** cujos timestamps não aparecem no ledger remoto: `20261206170000_index_customer_portal_token_foreign_keys.sql`, `20261206180000_enforce_payment_transaction_balance.sql`, `20261206190000_fix_peak_simultaneous_rental_stock.sql` e `20261206200000_atomic_rental_deposit_save.sql`.
- Cinco entradas remotas usam nomes com timestamp embutido, embora o arquivo local correspondente use apenas o slug.
- A migration `security_hardening_contracts_and_permissions` aparece duas vezes no ledger remoto, nos IDs `20261207164209` e `20261209142031`. O SQL armazenado nas duas entradas foi comparado e é idêntico; há apenas um arquivo local correspondente.

### Diferenças de conteúdo que exigem investigação

A comparação do SQL armazenado no ledger remoto com os arquivos atuais da branch `main` encontrou diferenças que não podem ser tratadas como simples renomeação sem uma revisão adicional:

- `enforce_team_permissions_on_definer_operations`: o SQL remoto tem 219 linhas e o arquivo local 121; o conteúdo diverge.
- `enforce_quote_create_permission_on_initial_snapshot`: os conteúdos divergem; precisa comparar a definição final da função com o schema efetivo.
- `consolidate_updated_at_triggers`: os conteúdos divergem; precisa confirmar se a diferença é apenas formatação/comentários ou SQL executável.
- `customer_activity_notifications`: o SQL remoto tem 34 linhas e o arquivo local 58; precisa confirmar quais instruções foram aplicadas e qual versão representa o schema atual.
- `customer_message_template_builtin_overrides`: há diferença textual; a equivalência semântica ainda não foi comprovada.

Alguns outros arquivos tiveram igualdade exata ou igualdade após remover apenas espaços/quebras finais. Isso não é suficiente para concluir que todo o histórico está reconciliado.

**Ação segura:** não executar `supabase db push`, `migration repair`, renomeação em massa ou aplicação manual de SQL. Primeiro comparar cada diferença com as definições reais do banco e com o histórico de deploy. Depois, preparar uma correção local revisável e testar em ambiente isolado, sem tocar nos dados de produção.

## Segurança e configuração

- O Supabase Advisor não apresentou problemas de saúde do projeto na consulta realizada.
- Permanecem avisos de segurança que exigem classificação: funções `SECURITY DEFINER`, tabelas com RLS sem policies e proteção nativa contra senhas vazadas desativada. Parte das tabelas sem policies não concede acesso direto a `anon` ou `authenticated`; não remover policies nem grants sem verificar o modelo de acesso.
- As funções privilegiadas examinadas usam `search_path` vazio. A revisão foi amostral, não uma inspeção individual completa de todas as funções.
- A configuração de SMTP/e-mail de produção não foi confirmada nesta auditoria.
- A proteção HIBP da PR #202 cobre os fluxos web de cadastro e redefinição; não cobre o app Flutter, chamadas diretas à API Auth nem senhas existentes. Ela não substitui a proteção nativa do Supabase.

## Testes ainda necessários antes de vender amplamente

1. Resolver e testar a reconciliação do histórico de migrations sem alterar dados existentes.
2. Confirmar SMTP, remetente, confirmação de e-mail, recuperação de senha e entrega real das mensagens.
3. Fazer teste visual em navegador real, em celular e desktop; o deploy foi confirmado, mas a inspeção visual real não foi concluída.
4. Fazer roteiro de ponta a ponta com conta de demonstração: cadastro, empresa, equipe/permissões, clientes, catálogo, agenda/reserva, orçamento, contrato/assinatura, recibo e financeiro.
5. Testar separação entre empresas e permissões de funcionário com contas de teste distintas.
6. Validar os fluxos Flutter/Android separadamente; a proteção HIBP adicionada recentemente é somente web.
7. Preparar dados fictícios e um roteiro de demonstração, sem usar dados reais de clientes.

## Decisão desta auditoria

- **Demonstração controlada:** liberada, deixando claro que é uma versão em validação.
- **Piloto com poucos usuários convidados:** somente depois dos testes operacionais e da revisão de migrations.
- **Lançamento comercial amplo:** não recomendado ainda.

Nenhuma alteração foi feita no banco de produção durante esta auditoria.
