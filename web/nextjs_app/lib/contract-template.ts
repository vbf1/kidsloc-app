export const contractClauses = [
  {
    title: 'CLÁUSULA 1ª – DO OBJETO, DATA E LOCAL',
    body: 'A LOCADORA aluga ao LOCATÁRIO os brinquedos, equipamentos e serviços identificados neste contrato, para utilização no evento, na data, horário e endereço informados. Qualquer alteração de data, horário ou local depende de comunicação prévia e confirmação da LOCADORA.',
  },
  {
    title: 'CLÁUSULA 2ª – DO VALOR E DO PAGAMENTO',
    body: 'O valor total e os itens contratados estão discriminados neste instrumento. Para confirmar e reservar a data do evento, o LOCATÁRIO pagará antecipadamente um sinal correspondente a 30% (trinta por cento) do valor total da locação. Os 70% (setenta por cento) restantes serão pagos à LOCADORA no ato da entrega dos brinquedos e equipamentos, antes do início da utilização. Os valores correspondentes ao sinal e ao saldo deverão constar discriminados no quadro financeiro deste contrato. Qualquer valor pago deverá ser registrado e abatido do total devido.',
  },
  {
    title: 'CLÁUSULA 3ª – DA ENTREGA, INSTALAÇÃO E SEGURANÇA',
    body: 'A LOCADORA será responsável por fornecer os brinquedos, equipamentos, materiais, insumos e monitores necessários à execução dos serviços que estiverem expressamente incluídos neste contrato, bem como pela equipe que disponibilizar. Também realizará a entrega, montagem, orientação de uso e retirada dos equipamentos quando esses serviços estiverem incluídos na contratação. O LOCATÁRIO deverá disponibilizar espaço adequado e seguro, informar previamente restrições de acesso e seguir as orientações recebidas. Os equipamentos deverão ser utilizados conforme sua finalidade e capacidade, sem alterações ou deslocamentos não autorizados. Os monitores fornecidos pela LOCADORA acompanharão as atividades e executarão as funções contratadas, mas não substituem a supervisão dos pais ou responsáveis legais pelas crianças.',
  },
  {
    title: 'CLÁUSULA 4ª – DAS RESPONSABILIDADES E DOS DANOS',
    body: 'A LOCADORA deverá entregar os equipamentos em condições adequadas de uso, realizar a instalação contratada e orientar sobre sua utilização segura. O LOCATÁRIO deverá zelar pelos bens durante a locação e comunicar imediatamente falhas, acidentes ou danos. Danos materiais comprovadamente causados por uso inadequado ou por descumprimento das orientações poderão ser cobrados pelo prejuízo efetivo demonstrado. Não serão imputados ao LOCATÁRIO defeitos preexistentes, falhas de manutenção ou desgaste natural. Cada parte responderá pelos danos que causar, conforme a legislação aplicável.',
  },
  {
    title: 'CLÁUSULA 5ª – DO CANCELAMENTO E DA REMARCAÇÃO',
    body: 'O pedido de cancelamento ou remarcação deverá ser comunicado à outra parte assim que possível. A remarcação dependerá de disponibilidade de agenda e confirmação da LOCADORA. Em caso de cancelamento, eventual devolução ou retenção de valores observará a antecedência do pedido, os serviços efetivamente prestados, os custos comprovados e os direitos assegurados ao consumidor por lei, inclusive o direito de arrependimento quando aplicável. Nenhuma disposição deste contrato afasta direitos previstos na legislação.',
  },
  {
    title: 'CLÁUSULA 6ª – DAS CONDIÇÕES FINAIS E DA ASSINATURA',
    body: 'As condições específicas da locação são as descritas neste contrato e em eventuais condições adicionais aceitas pelas partes. Qualquer alteração deverá ser registrada por escrito. A assinatura física ou eletrônica representa a aceitação das condições aqui descritas, preservada a identificação dos signatários e a integridade do documento. Cada parte terá acesso a uma cópia do contrato assinado.',
  },
] as const;

export function contractDate(value?: string | null) {
  if (!value) return 'Não informado';
  const date = new Date(value.length === 10 ? value + 'T00:00:00' : value);
  return Number.isNaN(date.getTime()) ? value : date.toLocaleDateString('pt-BR');
}

export function contractTime(value?: string | null) {
  return value || 'Não informado';
}


// Version 3 keeps the configured deposit percentage and amount in the signed snapshot.
export const contractClausesV3 = contractClauses.map((clause, index) => index === 1
  ? { ...clause, body: "O valor total e os itens contratados estão discriminados neste instrumento. Para confirmar e reservar a data do evento, o LOCATÁRIO pagará antecipadamente o sinal no valor e percentual indicados no quadro financeiro deste contrato. O saldo restante será pago à LOCADORA no ato da entrega dos brinquedos e equipamentos, antes do início da utilização. Os valores correspondentes ao sinal e ao saldo deverão constar discriminados no quadro financeiro deste contrato. Qualquer valor pago deverá ser registrado e abatido do total devido." }
  : clause);
