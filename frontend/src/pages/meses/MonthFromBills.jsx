// Um mês que ninguém digitou: a soma das contas do Caixa que pertencem a ele. Só leitura.
import React from 'react';
import { Keyboard } from 'lucide-react';
import { Badge, Button, ButtonLink, Panel, Section } from '../../components/ui';
import { money, plural } from '../../utils/format';
import { totalsOf, valuesOf } from './fields';
import MonthHeader from './MonthHeader';
import MonthSummary from './MonthSummary';
import TotalsTable from './TotalsTable';

const MonthFromBills = ({ month, bills, regime, onGo, onType }) => {
  const totals = totalsOf(valuesOf(bills.valores));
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
        <TotalsTable values={valuesOf(bills.valores)} regime={regime} />
        <MonthSummary totals={totals} />
      </div>
      <Section title="De onde vem cada valor" description="As contas do mês, juntas por categoria.">
        <div className="grid gap-4 lg:grid-cols-2 items-start">{table('EXPENSE', 'Saídas')}{table('REVENUE', 'Entradas')}</div>
      </Section>
    </div>
  );
};

export default MonthFromBills;
