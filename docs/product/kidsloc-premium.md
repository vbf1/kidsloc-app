# KidsLoc Premium — especificação de produto

Status: base Premium existente e expansão funcional em validação automatizada nesta branch. A publicação depende da aprovação dos checks e da aplicação das novas migrações. Teste ponta a ponta com uma empresa Premium ativa ainda pendente. Cobrança automática desativada.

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
- Gestão avançada da equipe com permissões individuais por módulo e ação, sujeitas às regras de acesso existentes; visualização financeira delegável, enquanto alterações financeiras permanecem restritas a administradores.
- Tarefas de equipe com responsáveis, prioridades, prazos, status, visibilidade por funcionário e trilha de auditoria.
- Agenda inteligente com visualizações mensal, semanal e diária, alertas de disponibilidade e destaque de dias de maior procura.
- Logística com rotas por data, paradas ordenadas de entrega/retirada, status operacional e abertura do trajeto no Google Maps.
- Recuperação de orçamentos com retornos agendados, notificações push para o responsável, acompanhamento de pendências e mensagens personalizadas.
- Evidências de manutenção com fotos privadas vinculadas ao histórico dos equipamentos.
- Fila de mensagens programadas com lembretes internos e texto pronto para abertura no WhatsApp.
- Painel de inteligência gerencial com indicadores financeiros e operacionais, itens mais locados, equipamentos sem movimentação e recomendações.

### Permissões avançadas da equipe
- Disponível apenas para administradores de empresas com Premium ativo.
- Permissões por funcionário nos módulos de clientes, estoque/brinquedos, locações/agenda, orçamentos/documentos, financeiro e manutenção.
- Ações configuráveis: visualizar, cadastrar, editar e excluir, respeitando as políticas de acesso existentes.
- As permissões funcionam como bloqueios adicionais; não elevam um funcionário a administrador nem concedem acesso a operações administrativas exclusivas.
- Alterações registradas em auditoria no banco de dados.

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

## Integrações ainda necessárias
- O agendamento de mensagens prepara o texto e dispara uma notificação push para quem agendou em até dez minutos após o horário previsto, se o aparelho estiver inscrito. O envio pelo WhatsApp ainda é confirmado manualmente pelo usuário.
- O envio automático e a confirmação de entrega exigem integração oficial com um provedor WhatsApp Business e credenciais próprias da empresa/plataforma.
- O painel gerencial atual calcula indicadores e recomendações por regras determinísticas. Perguntas em linguagem natural e análises generativas exigem uma chave de provedor de IA guardada no servidor (nunca no navegador).

## Cobrança futura
- Integração de cartão, checkout, recorrência e webhooks ficam desativados e não serão ativados sem decisão posterior.
- Preços não estão definidos nesta fase.
