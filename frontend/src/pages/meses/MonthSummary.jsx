// Quanto sobrou no mês e para onde foi o dinheiro, ao lado dos valores.
import React from 'react';
import { Panel } from '../../components/ui';
import MoneyPath from '../../components/money/MoneyPath';
import { brl, brl0, pct } from '../../utils/format';

const MonthSummary = ({ totals }) => (
  <Panel className="lg:sticky lg:top-6">
    {totals.faturamento + totals.impostos + totals.compras + totals.despesas > 0 ? (
      <>
        <p className="text-sm text-ink-2">{totals.operacao >= 0 ? 'Sobrou na operação' : 'Faltou na operação'}</p>
        <p className={`text-[32px] leading-tight font-heavy num ${totals.operacao < 0 ? 'text-neg' : ''}`}>{brl(Math.abs(totals.operacao))}</p>
        <p className="mb-5 text-ink-2">{totals.faturamento > 0 ? `${pct((totals.operacao / totals.faturamento) * 100, 1)} de ${brl0(totals.faturamento)} vendidos.` : 'O mês está sem faturamento.'}</p>
        <MoneyPath total={totals} height={32} compact />
        {(totals.outras_receitas > 0 || totals.saidas_capital > 0) && (
          <p className="mt-4 text-sm text-ink-2">
            {totals.outras_receitas > 0 && <>Com {brl0(totals.outras_receitas)} de outras receitas, o lucro líquido é {brl0(totals.lucro_liquido)}. </>}
            {totals.saidas_capital > 0 && <>Fora do resultado, saíram {brl0(totals.saidas_capital)} de capital.</>}
          </p>
        )}
      </>
    ) : <p className="text-ink-2">Comece pelo que a empresa vendeu. O resultado do mês aparece aqui enquanto você digita.</p>}
  </Panel>
);

export default MonthSummary;
