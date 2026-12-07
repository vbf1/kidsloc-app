# Auditoria de sobreposição de módulos — KidsLoc

**Data da revisão:** 06/12/2026  
**Escopo:** navegação e páginas Next.js, inicialização Flutter, Edge Functions, funções PostgreSQL, tabelas e políticas RLS relacionadas aos módulos.

## Resultado executivo

Foram encontrados módulos separados que representam partes do mesmo fluxo, além de código de serviço duplicado. A consolidação da interface preserva as rotas internas, permissões e dados existentes; não exige apagar registros.

## Consolidações de interface

| Agrupamento | O que passa a ficar junto | Motivo |
|---|---|---|
| Comunicação com clientes | Mensagens, mensagens programadas e retornos de orçamentos | São ações de contato e lembrete para clientes. As telas ficam em abas da mesma área. |
| LeadFesta | Funil de leads e prospecção de empresas | A prospecção alimenta o mesmo funil e usa as mesmas entidades de leads. |
| Locações | Lista de locações e Agenda | São duas visualizações do mesmo fluxo de reservas, datas e disponibilidade. |
| Financeiro e relatórios | Já estava agrupado na navegação | A rota antiga `/app/reports` redireciona para Financeiro; não precisa de item independente. |

As rotas individuais continuam funcionando para preservar links existentes. Os recursos Premium continuam verificando a assinatura na própria tela.

## Módulos que devem continuar separados

- **Brinquedos e serviços** e **Manutenção**: o primeiro administra o catálogo e a disponibilidade; o segundo controla ocorrências e manutenção dos itens.
- **Locações** e **Logística e rotas**: a locação é o registro comercial/operacional; a logística organiza entregas, retiradas e sequência de paradas.
- **Orçamentos** e **Contratos**: proposta comercial e documento de contratação são etapas diferentes.
- **Financeiro** e **Inteligência gerencial**: lançamentos, pagamentos e saldos não são a mesma coisa que indicadores gerenciais.
- **Gerenciar equipe** e **Tarefas da equipe**: administrar usuários, cargos e permissões é diferente de distribuir tarefas.
- **Clientes da empresa** e **Clientes na administração da plataforma**: possuem escopos de acesso distintos.
- **Plano da empresa** e **administração Premium**: autoatendimento da empresa e administração global da plataforma são funções diferentes.

## Duplicações de serviços e banco de dados

### Convite de funcionários

As Edge Functions `manage-employees` e `invite-company-member` continham lógica sobreposta para convidar ou vincular usuários. A tela de equipe usava a segunda, enquanto a primeira já concentrava listagem, alteração de cargo, remoção e também possuía um fluxo parcial de convite.

A consolidação centraliza a lógica em `manage-employees`. O endpoint antigo fica como adaptador de compatibilidade, sem repetir regras de convite. A autorização continua sendo revalidada pela RPC transacional `invite_company_member`.

### Funções de atualização de data

As funções abaixo têm corpo idêntico e fazem exatamente o mesmo que a função genérica `public.set_updated_at()`:

- `touch_customer_message_schedule_updated_at()`
- `touch_quote_followup_updated_at()`
- `touch_delivery_run_updated_at()`

Os gatilhos podem reutilizar `set_updated_at()`. A limpeza deve ser feita por migration versionada e testada; não foi aplicada diretamente ao banco de produção nesta etapa.

### Agendamentos semelhantes

As tabelas `customer_message_schedules` e `quote_followups` possuem campos semelhantes para horário, status e lembrete. Elas continuam separadas por enquanto porque uma aponta para uma locação e a outra para um orçamento, com regras de negócio próprias. A interface as reúne em uma central de relacionamento, sem misturar ou perder registros.

### Funções de membros da empresa

- `invite_company_member()`: cria um vínculo de membro sem sobrescrever um vínculo existente.
- `manage_company_member()`: altera cargo ou remove um vínculo existente.
- `add_company_member()`: função legada com comportamento de upsert, ainda referenciada por testes SQL e histórico de migrations.

As duas primeiras são complementares. `add_company_member()` é candidata a descontinuação, mas não deve ser removida até atualizar os testes e confirmar que não existe integração externa dependente dela.

### Políticas RLS duplicadas

Foram confirmadas duas duplicações exatas de políticas SELECT em `financial_transactions` e `payments`. A correção correspondente está na PR #174 e preserva a política equivalente restante. A migration ainda não foi aplicada ao banco remoto.

### Funções que parecem semelhantes, mas não devem ser unificadas

- `is_platform_owner_for_company()` é uma fachada RPC exposta com controles de permissão; não deve ser removida apenas por consultar o mesmo helper privado.
- `register_rental_payment_stage()` trata sinal e saldo de uma locação; `register_financial_payment()` registra um pagamento de um lançamento financeiro. Uma chama a outra e as responsabilidades são diferentes.
- `sign_company_rental_contract()` e `sign_public_rental_contract()` representam assinaturas por partes diferentes, com contextos de autenticação diferentes.

## Aplicativo móvel

O ponto de entrada Flutter abre `KidsLocWebApp` quando a configuração está presente. As telas nativas antigas de Agenda, Financeiro, Relatórios, Contratos, Manutenção, Orçamentos, Locações e Configurações foram confirmadas como inacessíveis pelo fluxo atual. A PR #177 removeu essas telas e os helpers exclusivos delas. O shell Flutter, tema/idioma, inicialização do Supabase, ponte nativa e inicialização de notificações push foram preservados. Os testes Flutter passaram.

## Verificações

- PR #175: consolidação da navegação e abas internas; testes, lint e build web concluídos com sucesso. A alteração foi integrada e publicada no GitHub Pages.
- PR #176: centralização do convite de funcionários; verificações web e Supabase passaram. As Edge Functions `manage-employees` e `invite-company-member` foram atualizadas no Supabase, ambas ativas com JWT verification.
- PR #177: remoção das telas nativas Flutter inacessíveis; formatação, análise e testes Flutter concluídos com sucesso.
- PR #174: políticas SELECT duplicadas removidas do repositório e do Supabase; as políticas equivalentes restantes foram verificadas.
- PR #178: consolidou os gatilhos `updated_at` no banco remoto; a migration versionada aguarda CI antes da integração ao repositório.
- PR #179: descontinuação da RPC legada `add_company_member`; em validação.
- Nenhuma tabela de dados foi apagada ou mesclada.
- A conferência visual final no navegador/celular ainda precisa ser feita após a publicação.
