// O caixa de hoje, no alto do Resumo: quanto há, o que vence e se vai faltar.
import React from 'react';
import { useLoad } from '../../hooks/useLoad';
import { ButtonLink, LoadError, Panel } from '../../components/ui';
import { useReadOnly } from '../../components/ui/readOnly';
import { CashAlert, CashFigures } from '../../components/cash/CashFigures';
import ForecastChart from '../../components/cash/ForecastChart';
import { plural } from '../../utils/format';
import { dayLong, today } from '../../utils/dates';

const CashToday = ({ params, group }) => {
  const readOnly = useReadOnly();
  const { data: cash, error, reload } = useLoad('/cash', params);
  // O caixa não segura o resto da tela: enquanto carrega, fica o espaço dele.
  if (error && !cash) return <LoadError onRetry={reload}>{error}</LoadError>;
  // Sem o saldo dos bancos, a previsão começaria do zero e acusaria uma falta que não existe.
  const started = cash && cash.bancos.length > 0;
  if (cash && !started && readOnly) return null;
  const bills = cash ? cash.pagar.qtd + cash.receber.qtd + cash.atrasado.pagar.qtd + cash.atrasado.receber.qtd : 0;
  return (
    <section aria-label="Caixa de hoje" className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
        <h2 className="text-xl sm:text-2xl font-heavy">Hoje, {dayLong(cash?.hoje ?? today())}</h2>
        {started && !group && <div className="flex flex-wrap gap-2"><ButtonLink size="sm" to="/caixa">Abrir o Caixa</ButtonLink><ButtonLink edits size="sm" to="/caixa?nova=saida">Conta nova</ButtonLink></div>}
      </div>
      {!cash ? <div className="h-[120px] rounded-[10px] bg-surface border border-line" aria-hidden="true" /> : !started ? (
        <Panel>
          <p className="font-semibold">{cash.tem_contas ? 'Falta o saldo dos bancos' : group ? 'As empresas deste grupo ainda não usam o Caixa' : 'Saiba se vai faltar dinheiro antes de faltar'}</p>
          <p className="mt-1 text-ink-2 max-w-[75ch]">
            {cash.tem_contas ? `Há ${plural(bills, 'conta', 'contas')} para os próximos 30 dias. Com o que há hoje em cada banco, esta tela mostra se o dinheiro vai dar.`
              : group ? 'Entre em uma empresa para cadastrar os bancos e as contas. Aqui aparece a soma delas.'
                : 'Cadastre o saldo dos bancos e o que há para pagar e receber.'}
          </p>
          {!group && <div className="mt-4 flex flex-wrap gap-2"><ButtonLink size="sm" variant="primary" to="/caixa/bancos">Cadastrar banco</ButtonLink><ButtonLink size="sm" to="/caixa">Abrir as contas</ButtonLink></div>}
        </Panel>
      ) : (
        <>
          <CashFigures cash={cash} />
          {cash.tem_contas && <CashAlert cash={cash} />}
          {cash.tem_contas && (
            <Panel>
              <h3 className="font-semibold mb-3">Quanto vai ter no caixa, dia a dia</h3>
              <ForecastChart dias={cash.dias} />
            </Panel>
          )}
        </>
      )}
    </section>
  );
};

export default CashToday;
