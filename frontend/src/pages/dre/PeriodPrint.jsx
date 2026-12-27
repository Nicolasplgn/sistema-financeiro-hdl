// O que sai na impressora: a DRE formal do período escolhido, linha por linha.
import React from 'react';
import { REGIME_LABEL } from '../../utils/format';
import { dayText, today } from '../../utils/dates';
import { acc, accPct } from './accounting';
import { change, span } from './period';

const PeriodPrint = ({ company, period, year, ready, lines, compare }) => {
  const total = lines.find((l) => l.id === 'receita_liquida')?.total ?? 0;
  const shown = lines.filter((l) => l.kind !== 'item' || Math.abs(l.total) > 0.005 || compare.some((c) => Math.abs(c.before.get(l.id) ?? 0) > 0.005));
  return (
    <div>
      <div className="flex justify-between gap-8 mb-3">
        <div>
          <h1 className="text-lg font-heavy">Demonstração do Resultado do Exercício</h1>
          <p className="font-semibold">{company.razao_social || company.nome}</p>
          <p>CNPJ {company.cnpj || 'não informado'}, {REGIME_LABEL[company.regime] || company.regime}</p>
        </div>
        <div className="text-right"><p className="font-semibold">{period.mode === 'ano' ? `Exercício de ${year}` : period.name.replace(/^./, (c) => c.toUpperCase())}</p>{ready.length < period.idx.length && <p>Meses somados: {span(ready)}</p>}<p>Valores em reais</p>{company.office && <p>Contabilidade: {company.office}</p>}</div>
      </div>
      <table className="sheet">
        <thead><tr><th className="text-left">Conta</th><th className="text-right">Valor</th><th className="text-right">% da líquida</th>{compare.map((c) => <React.Fragment key={c.id}><th className="text-right">{c.label.replace('Contra ', '')}</th><th className="text-right">Variação</th></React.Fragment>)}</tr></thead>
        <tbody>
          {shown.map((l) => (
            <tr key={l.id} className={l.kind === 'subtotal' || l.kind === 'result' ? 'total' : ''}>
              <td className="cell" style={{ fontWeight: l.kind === 'item' ? 400 : 650, paddingLeft: l.kind === 'item' ? 22 : undefined }}>{l.code} {l.label}</td>
              <td className="cell text-right num">{acc(l.total)}</td>
              <td className="cell text-right num">{accPct(total ? (l.total / total) * 100 : null)}</td>
              {compare.map((c) => { const b = c.before.get(l.id) ?? 0; const n = c.now.get(l.id) ?? 0; return <React.Fragment key={c.id}><td className="cell text-right num">{acc(b)}</td><td className="cell text-right num">{change(n, b, l.kind === 'subtotal' || l.kind === 'result')?.text ?? '–'}</td></React.Fragment>; })}
            </tr>
          ))}
        </tbody>
      </table>
      <p className="mt-2">Entre parênteses, o que reduz o resultado. {compare.length > 0 && 'Variação é quanto a linha cresceu ou encolheu. '}{compare.map((c) => c.note).filter(Boolean).join(' ')} Emitida pelo Razão Clara em {dayText(today(), { year: true })}.</p>
    </div>
  );
};

export default PeriodPrint;
