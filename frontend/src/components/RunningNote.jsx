import React from 'react';
import { Alert } from './ui';
import { monthName } from '../utils/format';

/** O mês corrente, somado das contas do Caixa, já conta nos totais, mas ainda vai mudar. */
const RunningNote = ({ months }) => (months.length === 0 ? null : (
  <Alert>{monthName(months[0], { capital: true })} ainda está em andamento: soma as contas do Caixa até aqui e vai mudar até o fim do mês.</Alert>
));

export default RunningNote;
