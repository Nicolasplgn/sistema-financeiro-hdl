// Os totais de um mês, só para ler: o que vendeu, os impostos, os gastos e o que sobrou.
import React from 'react';
import { CalcCell, SheetFrame } from '../../components/ui/sheet';
import { Swatch } from '../../components/money';
import { brl } from '../../utils/format';
import { COSTS, OUTSIDE, REVENUES, TAXES, totalsOf } from './fields';

const TotalsTable = ({ values, regime }) => {
  const totals = totalsOf(values);
  const group = (nature, label, fields, totalLabel, totalKey) => {
    const rows = fields.filter((f) => Math.abs(values[f.key]) > 0.005);
    return (
      <React.Fragment key={label}>
        {rows.length > 0 && <tr className="group"><td colSpan={2}><span className="inline-flex items-center gap-2"><Swatch nature={nature} />{label}</span></td></tr>}
        {rows.map((f) => <tr key={f.key}><td className="cell">{regime === 'SIMPLES' && f.simples ? f.simples : f.label}</td><CalcCell value={values[f.key]} /></tr>)}
        <tr className="total"><td className="cell">{totalLabel}</td><td className="cell text-right num">{brl(totals[totalKey])}</td></tr>
      </React.Fragment>
    );
  };
  return (
    <SheetFrame>
      <table className="sheet">
        <thead><tr><th className="text-left">Total do mês</th><th className="text-right w-[170px]">Valor em R$</th></tr></thead>
        <tbody>
          {group('revenue', 'O que a empresa vendeu', REVENUES, 'Faturamento', 'faturamento')}
          {group('tax', 'Impostos', TAXES, 'Total de impostos', 'impostos')}
          {group('cost', 'Compras e despesas', COSTS, totals.operacao >= 0 ? 'Sobrou na operação' : 'Faltou na operação', 'operacao')}
          {group('revenue', 'Fora da operação', OUTSIDE, 'Lucro líquido', 'lucro_liquido')}
        </tbody>
      </table>
    </SheetFrame>
  );
};

export default TotalsTable;
