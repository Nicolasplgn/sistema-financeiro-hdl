// O caminho do dinheiro: barra única e, embaixo, cada parte com valor e peso.
import React from 'react';
import { SplitBar, Swatch } from './index';
import { moneyPath } from '../../utils/money';
import { brl, pct } from '../../utils/format';

/**
 * total: totais do servidor. previous: { total, label } do mesmo período antes (opcional).
 */
const MoneyPath = ({ total, previous, height = 40, compact = false }) => {
  const parts = moneyPath(total);
  const share = (v, base) => (base > 0 ? pct((v / base) * 100, 1) : '—');
  const before = previous && moneyPath(previous.total);
  return (
    <div>
      <SplitBar parts={parts} height={height} />
      <table className="list mt-3">
        <thead>
          <tr>
            <th><span className="sr-only">Destino</span></th>
            <th className="r">Valor</th>
            <th className="r">{compact ? '% da venda' : <><span className="sm:hidden">% da venda</span><span className="hidden sm:inline">Do que foi vendido</span></>}</th>
            {before && <th className="r hidden sm:table-cell">{previous.label}</th>}
          </tr>
        </thead>
        <tbody>
          {parts.map((p, i) => (
            <tr key={p.id}>
              <td><span className="inline-flex items-center gap-2.5"><Swatch nature={p.nature} /><span className={p.id === 'operacao' ? 'font-semibold' : undefined}>{p.label}</span></span></td>
              <td className="r num font-semibold whitespace-nowrap">{brl(Math.abs(p.value))}</td>
              <td className="r num">{share(Math.abs(p.value), total.faturamento)}</td>
              {before && <td className="r num hidden sm:table-cell">{brl(Math.abs(before[i].value))}</td>}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
};

export default MoneyPath;
