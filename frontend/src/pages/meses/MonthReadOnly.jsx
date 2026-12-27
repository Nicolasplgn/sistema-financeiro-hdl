// O mês para quem só acompanha: os totais, as contas que os formam e, se falta, o pedido à contabilidade.
import React, { useState } from 'react';
import { useLoad } from '../../hooks/useLoad';
import { Badge, Button, Loading, LoadError, Panel, Section } from '../../components/ui';
import RequestMonths from '../../components/RequestMonths';
import { calmCase, currentMonth, money, monthName } from '../../utils/format';
import MonthHeader from './MonthHeader';
import MonthSummary from './MonthSummary';
import TotalsTable from './TotalsTable';
import { totalsOf, valuesOf } from './fields';

const Details = ({ details }) => {
  const [all, setAll] = useState(false);
  const part = (type, title) => {
    const rows = details.filter((d) => (d.type === 'REVENUE') === (type === 'REVENUE')).sort((a, b) => Math.abs(b.amount) - Math.abs(a.amount));
    if (rows.length === 0) return null;
    return (
      <Panel padded={false}>
        <table className="list">
          <thead><tr><th>{title}</th><th className="r">Valor</th></tr></thead>
          <tbody>{(all ? rows : rows.slice(0, 15)).map((d) => <tr key={d.id}><td>{calmCase(d.description) || d.category_name}<span className="block text-xs text-ink-2">{d.category_name}</span></td><td className="r num">{money(d.amount)}</td></tr>)}</tbody>
        </table>
      </Panel>
    );
  };
  return (
    <Section title="De onde vem cada valor" description="As contas do mês, da maior para a menor." actions={!all && details.length > 15 && <Button size="sm" onClick={() => setAll(true)}>Ver todas</Button>}>
      <div className="grid gap-4 lg:grid-cols-2 items-start">{part('EXPENSE', 'Saídas')}{part('REVENUE', 'Entradas')}</div>
    </Section>
  );
};

const MonthReadOnly = ({ month, situacao, company, onGo }) => {
  const entry = useLoad('/entries', { companyId: company.id, month });
  const bills = useLoad('/bills/month', { companyId: company.id, month });
  const requests = useLoad(company.office_id ? '/requests' : null, { companyId: company.id });
  if (entry.error) return <LoadError onRetry={entry.reload}>{entry.error}</LoadError>;
  if (entry.loading || bills.loading) return <Loading label={`Abrindo ${monthName(month)}…`} />;
  const summed = !entry.data && bills.data?.soma === 'sim' ? bills.data.valores : null;
  const source = entry.data ?? summed;
  if (!source) {
    return (
      <div className="space-y-6">
        <MonthHeader month={month} onGo={onGo} badge={<Badge tone={situacao === 'futuro' ? 'neutral' : 'warn'}>{situacao === 'futuro' ? 'Ainda não chegou' : 'Falta lançar'}</Badge>} />
        {month > currentMonth() ? <p className="text-ink-2">Este mês ainda não começou.</p> : <Panel><p className="mb-4">{monthName(month, { capital: true })} ainda não está pronto.</p><RequestMonths key={month} company={company} months={[month]} requests={requests.data ?? []} onChanged={requests.reload} /></Panel>}
      </div>
    );
  }
  const values = valuesOf(source);
  return (
    <div className="space-y-8">
      <MonthHeader month={month} onGo={onGo} badge={<Badge tone="pos">{summed ? 'Soma das contas do Caixa' : 'Lançado'}</Badge>} />
      <div className="grid gap-8 lg:grid-cols-[minmax(0,1.15fr)_minmax(0,1fr)] items-start">
        <TotalsTable values={values} regime={company.tax_regime} />
        <MonthSummary totals={totalsOf(values)} />
      </div>
      {entry.data?.notes && <Section title="Observações"><p className="whitespace-pre-line max-w-[80ch]">{entry.data.notes}</p></Section>}
      {entry.data?.details?.length > 0 && <Details details={entry.data.details} />}
    </div>
  );
};

export default MonthReadOnly;
