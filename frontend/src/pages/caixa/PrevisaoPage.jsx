// Previsão: quanto vai ter no caixa em cada dia, com o que faz o saldo mudar.
import React, { useMemo, useState } from 'react';
import { useLoad } from '../../hooks/useLoad';
import { ButtonLink, EmptyState, Loading, LoadError, Panel, Section, Segmented, Toggle } from '../../components/ui';
import ChartPanel from '../../components/charts/ChartPanel';
import { CashAlert, CashFigures } from '../../components/cash/CashFigures';
import ForecastChart from '../../components/cash/ForecastChart';
import { brl, money } from '../../utils/format';
import { dayText } from '../../utils/dates';
import { cx } from '../../utils/cx';
import { useCaixa } from './useCaixa';

/** E se os atrasados a receber entrassem hoje? */
const withLate = (cash) => {
  const extra = cash.atrasado.receber.valor;
  const dias = cash.dias.map((d, i) => ({ ...d, entra: i === 0 ? d.entra + extra : d.entra, saldo: Math.round((d.saldo + extra) * 100) / 100 }));
  const menor = dias.reduce((low, d) => (d.saldo < low.saldo ? d : low));
  return {
    ...cash, dias, menor, atrasado: { ...cash.atrasado, receber: { qtd: 0, valor: 0 } },
    falta: menor.saldo < 0 ? { desde: dias.find((d) => d.saldo < 0).dia, valor: -menor.saldo, cobrar_resolve: false } : null,
  };
};

const PrevisaoPage = () => {
  const { companyId, cash: base, banks } = useCaixa();
  const [days, setDays] = useState('30');
  const [late, setLate] = useState(false);
  const { data, error, reload } = useLoad('/cash', { companyId, days, items: 1 });
  const cash = useMemo(() => (data && late ? withLate(data) : data), [data, late]);

  if (!base.tem_contas) return <EmptyState title="A previsão nasce das contas" description="Digite o que há para pagar e receber, ou traga os custos de Preços. O saldo de cada dia aparece aqui." action={<ButtonLink to="/caixa" variant="primary">Abrir as contas</ButtonLink>} />;
  // Sem o saldo dos bancos, a conta começaria do zero e acusaria uma falta que não existe.
  if (banks.length === 0) return <EmptyState title="Falta o saldo dos bancos" description="As contas já estão aqui. Com o que há hoje em cada banco, a previsão mostra se o dinheiro vai dar." action={<ButtonLink to="/caixa/bancos" variant="primary">Cadastrar banco</ButtonLink>} />;
  if (error && !data) return <LoadError onRetry={reload}>{error}</LoadError>;

  const picker = <Segmented label="Quantos dias" value={days} onChange={setDays} items={[{ id: '30', label: '30 dias' }, { id: '60', label: '60 dias' }, { id: '90', label: '90 dias' }]} />;
  if (!cash) return <div className="space-y-5">{picker}<Loading label="Somando os dias…" /></div>;

  const itemsOf = (day, first) => cash.itens.filter((i) => (first ? (i.due_date < day ? i.type === 'EXPENSE' || late : i.due_date === day) : i.due_date === day));
  const rows = cash.dias.map((d, i) => ({ ...d, itens: itemsOf(d.dia, i === 0) })).filter((d, i) => i === 0 || d.itens.length > 0);
  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center gap-x-6 gap-y-3">
        {picker}
        {data.atrasado.receber.qtd > 0 && <Toggle checked={late} onChange={setLate} label={`E se os ${brl(data.atrasado.receber.valor)} atrasados entrarem hoje?`} />}
      </div>
      <CashFigures cash={data} />
      <CashAlert cash={cash} />
      <ChartPanel title="Quanto vai ter no caixa, dia a dia" description="O que está atrasado para pagar sai hoje. O que está atrasado para receber só conta quando o dinheiro chegar." height={null}><ForecastChart dias={cash.dias} height={300} /></ChartPanel>
      <Section title="O que muda o saldo">
        <Panel padded={false} className="overflow-x-auto">
          <table className="list">
            <thead><tr><th>Dia</th><th>O que entra e o que sai</th><th className="r hidden sm:table-cell">Entra</th><th className="r hidden sm:table-cell">Sai</th><th className="r">Saldo no fim do dia</th></tr></thead>
            <tbody>
              {rows.map((d) => (
                <tr key={d.dia}>
                  <td className="num whitespace-nowrap align-top">{dayText(d.dia)}{d.dia === data.hoje && <span className="block text-xs text-ink-2">Hoje</span>}</td>
                  <td>{d.itens.length === 0 ? <span className="text-ink-2">Nada previsto</span> : <div className={cx(d.itens.length > 5 && 'xl:columns-2 xl:gap-8')}>{d.itens.map((i) => <span key={i.id} className="block break-inside-avoid">{i.description}{i.due_date < data.hoje && <span className="text-neg"> (atrasada)</span>} <span className={cx('num text-sm', i.type === 'REVENUE' ? 'text-pos' : 'text-ink-2')}>{i.type === 'REVENUE' ? '+' : '−'} {money(i.amount)}</span></span>)}</div>}</td>
                  <td className="r num text-pos hidden sm:table-cell">{d.entra > 0 ? money(d.entra) : ''}</td>
                  <td className="r num hidden sm:table-cell">{d.sai > 0 ? money(d.sai) : ''}</td>
                  <td className={cx('r num font-semibold whitespace-nowrap', d.saldo < 0 && 'text-neg')}>{brl(d.saldo)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </Panel>
      </Section>
    </div>
  );
};

export default PrevisaoPage;
