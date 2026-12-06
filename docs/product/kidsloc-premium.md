# KidsLoc Premium — especificação de produto

Status: proposta funcional; cobrança ainda não ativada.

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
- Ao encerrar Premium, dados já cadastrados não serão apagados. Apenas funções Premium deixam de aceitar novas operações; o portal já emitido deve seguir uma política explícita de validade/revogação.

## Decisões pendentes antes da cobrança real

1. Provedor de pagamento e método de cobrança recorrente.
2. Preço mensal e anual, se houver, e eventual período de teste.
3. Prazo de tolerância para pagamento atrasado.
4. Regra para links do Portal do Cliente quando a assinatura expirar.

Nenhuma cobrança ou assinatura real está habilitada enquanto essas decisões e o fluxo de webhook não estiverem implementados e testados.
