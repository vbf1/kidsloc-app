# KidsLoc Premium — especificação de produto

Status: estrutura técnica em implementação; cobrança automática desativada.

## Plano Gratuito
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
- Personalização de documentos e do portal com a identidade visual da empresa (logo, cores e mensagem de boas-vindas).
- Ferramentas avançadas de gestão de equipe.

## Operação inicial: Pix com ativação manual
- O cliente paga por Pix diretamente ao responsável pela plataforma; não existe checkout ou cobrança automática nesta fase.
- Depois de confirmar o recebimento, o proprietário da plataforma seleciona a empresa no painel administrativo e ativa o Premium manualmente.
- A ativação registra administrador responsável, data, período de validade, referência opcional do Pix e observação administrativa.
- A validade é definida no momento da ativação; não existe preço ou recorrência configurados pelo sistema.
- O proprietário pode desativar o Premium pelo painel. A alteração fica registrada no histórico.
- Apenas o proprietário da plataforma pode ativar/desativar. Administradores das empresas podem consultar o próprio plano, mas não podem alterar a assinatura.
- Nunca armazenar chave Pix, senha bancária, comprovante com dados pessoais desnecessários ou dados de cartão. A referência do pagamento deve ser apenas um identificador de transação, se necessário.

## Segurança e regras
- A assinatura pertence à empresa, nunca apenas ao usuário.
- O acesso Premium é validado no servidor e no escopo da empresa ativa.
- O cliente não pode ativar Premium alterando dados no navegador.
- Estados previstos: pending, trialing, active, past_due, cancelled e expired.
- A tabela de assinatura não é acessível diretamente pelo navegador.
- Ações administrativas são autorizadas no banco por verificação do papel de proprietário da plataforma e registradas em tabela de auditoria.
- Ao encerrar Premium, dados já cadastrados não serão apagados.

## Cobrança futura
- Integração de cartão, checkout, recorrência e webhooks ficam desativados e não serão ativados sem decisão posterior.
- Preços não estão definidos nesta fase.
