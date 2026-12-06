# KidsLoc Premium — especificação de produto

Status: estrutura técnica em implementação; cobrança ainda não ativada.

## Plano Gratuito

Permanece disponível sem cobrança e inclui:
- Cadastro de clientes, brinquedos e serviços.
- Agenda, reservas e disponibilidade.
- Orçamentos, contratos e recibos.
- Controle financeiro essencial.
- Notificações e alertas básicos, incluindo reservas, pagamentos e manutenção.

As notificações essenciais não serão removidas do plano gratuito.

## Plano Premium

Inclui tudo do Gratuito e acrescenta:
- Portal exclusivo do cliente com link individual e prazo de validade.
- Galeria dos brinquedos/serviços incluídos em cada reserva.
- Acompanhamento da reserva, datas, horários, endereço, valores, sinal, pagamentos, saldo e contrato.
- Relatórios gerenciais avançados.
- Personalização de documentos e do portal com a identidade visual da empresa.
- Ferramentas avançadas de gestão de equipe.

## Regras de ativação

- A assinatura pertence à empresa, nunca apenas ao usuário.
- O acesso Premium deve ser validado no servidor e sempre no escopo da empresa ativa.
- O cliente não pode ativar Premium alterando dados no navegador.
- Estados previstos: pending, trialing, active, past_due, cancelled e expired.
- Somente confirmação confiável do provedor de pagamento (webhook assinado) ou ação administrativa auditada pode ativar ou alterar a assinatura.
- Cancelamento deve respeitar o fim do período pago; inadimplência deve seguir período de tolerância definido antes do lançamento.
- Ao encerrar Premium, dados já cadastrados não serão apagados. Novos links deixam de ser emitidos; links já enviados continuam válidos até o próprio vencimento, a menos que o administrador os desative ou gere outro link.

## Decisões pendentes antes da cobrança real

1. Provedor de pagamento e método de cobrança recorrente.
2. Preço mensal e anual, se houver, e eventual período de teste.
3. Prazo de tolerância para pagamento atrasado.
4. Regra para links do Portal do Cliente quando a assinatura expirar.

Nenhuma cobrança ou assinatura real está habilitada enquanto essas decisões e o fluxo de webhook não estiverem implementados e testados.

## Base técnica já preparada

- Tabela de assinatura por empresa, com plano, estado, período, provedor, preço, valor, moeda e tolerância de inadimplência.
- Tabela de eventos de cobrança com identificador único por provedor e hash do payload para idempotência; não armazena dados brutos de cartão.
- A tabela de assinatura e o ledger não são acessíveis diretamente por usuários do navegador; operações de cobrança ficam reservadas ao servidor.
- RPC de leitura do plano verifica a associação do usuário à empresa solicitada.
- A função do Portal do Cliente possui um bloqueio de entitlement preparado para ser ativado após a migration e a integração de cobrança estarem prontas.

## Critérios de conclusão do Portal do Cliente

- Testar geração do link por administrador autenticado em uma locação real.
- Abrir o link em sessão anônima e confirmar fotos, dados, valores, contrato e contato.
- Confirmar expiração, revogação do link anterior e bloqueio após expiração.
- A base de produção tem locações e contratos de teste, mas ainda não há links ativos; a validação real do fluxo autenticado permanece pendente.
