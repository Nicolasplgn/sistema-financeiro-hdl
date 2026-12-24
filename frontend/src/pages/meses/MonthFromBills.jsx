// Um mês que ninguém digitou: a soma das contas do Caixa que pertencem a ele. Só leitura.
import React from 'react';
import { Keyboard } from 'lucide-react';
import { Badge, Button, ButtonLink, Panel, Section } from '../../components/ui';
import { CalcCell, SheetFrame } from '../../components/ui/sheet';
import { Swatch } from '../../components/money';
import { brl, money, plural } from '../../utils/format';
import { COSTS, OUTSIDE, REVENUES, TAXES, totalsOf, valuesOf } from './fields';
import MonthHeader from './MonthHeader';
import MonthSummary from './MonthSummary';

const MonthFromBills = ({ month, bills, regime, onGo, onType }) => {
  const values = valuesOf(bills.valores);
  const totals = totalsOf(values);
  const group = (nature, label, fields, totalLabel, totalKey) => {
    const rows = fields.filter((f) => values[f.key] > 0);
    return (
      <React.Fragment key={label}>
        {rows.length > 0 && <tr className="group"><td colSpan={2}><span className="inline-flex items-center gap-2"><Swatch nature={nature} />{label}</span></td></tr>}
        {rows.map((f) => <tr key={f.key}><td className="cell">{regime === 'SIMPLES' && f.simples ? f.simples : f.label}</td><CalcCell value={values[f.key]} /></tr>)}
        <tr className="total"><td className="cell">{totalLabel}</td><td className="cell text-right num">{brl(totals[totalKey])}</td></tr>
      </React.Fragment>
    );
  };
  const table = (type, title) => {
    const rows = bills.contas.filter((c) => c.tipo === type);
    if (rows.length === 0) return null;
    return (
      <Panel padded={false}>
        <table className="list">
          <thead><tr><th>{title}</th><th className="r">Valor</th></tr></thead>
          <tbody>{rows.map((c) => <tr key={`${c.nome}-${c.categoria}`}><td>{c.nome}</td><td className="r num">{money(c.total)}</td></tr>)}</tbody>
        </table>
      </Panel>
    );
  };
  return (
    <div className="space-y-8">
      <MonthHeader month={month} onGo={onGo} badge={<Badge tone={bills.parcial ? 'warn' : 'pos'}>{bills.parcial ? 'Em andamento' : 'Lançado pelas contas'}</Badge>}>
        <div className="ml-auto flex flex-wrap items-center gap-2">
          <Button icon={Keyboard} onClick={onType}>Digitar os totais no lugar</Button>
          <ButtonLink to="/caixa" variant="primary">Abrir o Caixa</ButtonLink>
        </div>
      </MonthHeader>
      <p className="text-ink-2 max-w-[90ch] !mt-4">Soma de {plural(bills.qtd, 'conta', 'contas')} do Caixa que {bills.qtd === 1 ? 'pertence' : 'pertencem'} a este mês, pagas ou não.{bills.parcial ? ' Muda sozinho a cada conta nova.' : ''} Para mudar um valor, mude a conta.</p>
      <div className="grid gap-8 lg:grid-cols-[minmax(0,1.15fr)_minmax(0,1fr)] items-start">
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
        <MonthSummary totals={totals} />
      </div>
      <Section title="De onde vem cada valor" description="As contas do mês, juntas por categoria.">
        <div className="grid gap-4 lg:grid-cols-2 items-start">{table('EXPENSE', 'Saídas')}{table('REVENUE', 'Entradas')}</div>
      </Section>
    </div>
  );
};

export default MonthFromBills;
