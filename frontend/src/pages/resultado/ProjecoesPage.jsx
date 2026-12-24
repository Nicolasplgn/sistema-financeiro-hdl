// Projeções: os próximos 12 meses a partir do histórico, com as premissas à mão.
import React, { useMemo, useState } from 'react';
import { Bar, Line } from 'react-chartjs-2';
import { useSession } from '../../app/SessionContext';
import { useLoad } from '../../hooks/useLoad';
import { useCharts } from '../../utils/charts';
import { Alert, Button, ButtonLink, EmptyState, Field, Input, Loading, LoadError, Panel, Section, Segmented, Toggle } from '../../components/ui';
import ChartPanel from '../../components/charts/ChartPanel';
import MoneyPath from '../../components/money/MoneyPath';
import { brl0, money, monthLabel, monthName, pct, qty, toNumber } from '../../utils/format';
import { project, trendOf } from './projection';

const Slider = ({ label, value, onChange, min, max, color, hint }) => (
  <label className="block">
    <span className="flex justify-between gap-3 font-semibold"><span>{label}</span><span className="num">{pct(value, 1)} ao mês</span></span>
    <input type="range" className="slider mt-1" min={min} max={max} step="0.1" value={value} onChange={(e) => onChange(Number(e.target.value))} style={{ '--slider': color, '--fill': `${((value - min) / (max - min)) * 100}%` }} />
    {hint && <span className="block text-sm text-ink-2">{hint}</span>}
  </label>
);

const Projection = ({ history }) => {
  const charts = useCharts();
  const [base, setBase] = useState('media');
  const [growth, setGrowth] = useState(0);
  const [costGrowth, setCostGrowth] = useState(0);
  const [seasonal, setSeasonal] = useState(true);
  const [cash, setCash] = useState('');
  const [scenario, setScenario] = useState('todos');
  const p = useMemo(() => project({ history, base, growth, costGrowth, seasonal }), [history, base, growth, costGrowth, seasonal]);
  const c = charts.color;
  const labels = p.months.map((m) => monthLabel(m.mes));
  const show = (s) => scenario === 'todos' || scenario === s;
  const trend = () => { const t = trendOf(history.map((m) => m.faturamento)); const clamp = (v, a, b) => Number(Math.min(b, Math.max(a, v)).toFixed(1)); setGrowth(clamp(t, -15, 15)); setCostGrowth(clamp(t * 0.8, -5, 15)); };
  const runway = toNumber(cash) > 0 && p.total.despesas > 0 ? toNumber(cash) / (p.total.despesas / 12) : null;
  const t = p.total;

  return (
    <div className="space-y-8">
      {history.length < 6 && <Alert tone="warning">A projeção usa só {history.length === 1 ? '1 mês lançado' : `${history.length} meses lançados`}. Quanto mais meses, mais confiável ela fica.</Alert>}
      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.7fr)] items-start">
        <Panel className="space-y-6">
          <div>
            <p className="font-semibold mb-2">Partir de</p>
            <Segmented label="Partir de" value={base} onChange={setBase} items={[{ id: 'media', label: `Média de ${Math.min(history.length, 12)} meses` }, { id: 'ultimo', label: monthName(history[history.length - 1].mes, { capital: true, year: false }) }]} />
            <p className="mt-2 text-sm text-ink-2 num">{brl0(p.revenue)} vendidos e {brl0(p.expenses)} de despesas por mês.</p>
          </div>
          <Slider label="Vendas crescem" value={growth} onChange={setGrowth} min={-15} max={15} color="var(--m-revenue)" />
          <Slider label="Despesas crescem" value={costGrowth} onChange={setCostGrowth} min={-5} max={15} color="var(--m-cost)" />
          <div className="flex flex-wrap gap-2">
            <Button size="sm" disabled={history.length < 2} onClick={trend}>Usar a tendência real</Button>
            <Button size="sm" variant="ghost" onClick={() => { setGrowth(0); setCostGrowth(0); }}>Zerar</Button>
          </div>
          <Toggle checked={seasonal} onChange={setSeasonal} label="Contar a época do ano" description="Novembro e dezembro vendem 15% a mais; janeiro e fevereiro, 15% a menos." />
          <Field label="Dinheiro em caixa hoje" hint={runway === null ? 'Para saber quantos meses de despesas ele paga.' : undefined}><Input prefix="R$" inputMode="decimal" value={cash} onChange={(e) => setCash(e.target.value)} placeholder="0,00" /></Field>
          {runway !== null && <Alert tone={runway < 4 ? 'warning' : 'info'} title={`Paga ${qty(runway, 1)} meses de despesas`}>Sem vender nada, com {brl0(t.despesas / 12)} de despesas por mês.{runway < 4 ? ' Menos de 4 meses é pouca folga.' : ''}</Alert>}
        </Panel>
        <div className="grid gap-4 min-w-0">
          <Panel>
            <h2 className="text-xl font-heavy max-w-[34ch]">{t.operacao >= 0 ? `Em 12 meses, sobrariam ${brl0(t.operacao)}` : `Em 12 meses, faltariam ${brl0(-t.operacao)}`}</h2>
            <p className="mt-1 mb-4 text-ink-2">{monthName(p.months[0].mes, { capital: true })} a {monthName(p.months[11].mes)}, com {brl0(t.faturamento)} vendidos. Impostos ({pct(p.taxRate * 100, 1)}) e compras ({pct(p.buyRate * 100, 1)}) mantêm o peso que têm hoje na venda.</p>
            <MoneyPath total={t} height={32} compact />
          </Panel>
          <ChartPanel
            title="Faturamento projetado" description="Otimista soma 5 pontos ao crescimento mensal; pessimista tira 10."
            actions={<Segmented label="Cenário" value={scenario} onChange={setScenario} items={[{ id: 'todos', label: 'Todos' }, { id: 'otimista', label: 'Otimista' }, { id: 'realista', label: 'Realista' }, { id: 'pessimista', label: 'Pessimista' }]} />}
          >
            <Line
              data={{
                labels,
                datasets: [
                  show('otimista') && charts.line('Otimista', p.months.map((m) => m.otimista), c.profit, { borderDash: [6, 5], pointRadius: 0 }),
                  show('realista') && charts.line('Realista', p.months.map((m) => m.realista), c.revenue),
                  show('pessimista') && charts.line('Pessimista', p.months.map((m) => m.pessimista), c.loss, { borderDash: [2, 4], pointRadius: 0 }),
                  charts.line('Despesas', p.months.map((m) => m.despesas), c.cost, { pointRadius: 0 }),
                ].filter(Boolean),
              }}
              options={charts.options()}
            />
          </ChartPanel>
        </div>
      </div>
      <Section title="Mês a mês, no cenário realista">
        <Panel padded={false} className="overflow-x-auto">
          <table className="list min-w-[760px]">
            <thead><tr><th>Mês</th><th className="r">Faturamento</th><th className="r">Impostos</th><th className="r">Compras</th><th className="r">Despesas</th><th className="r">Sobra da operação</th></tr></thead>
            <tbody>{p.months.map((m) => <tr key={m.mes}><td className="font-semibold">{monthName(m.mes, { capital: true })}</td><td className="r num">{money(m.realista, 0)}</td><td className="r num">{money(m.impostos, 0)}</td><td className="r num">{money(m.compras, 0)}</td><td className="r num">{money(m.despesas, 0)}</td><td className={`r num font-semibold ${m.sobra < 0 ? 'text-neg' : ''}`}>{money(m.sobra, 0)}</td></tr>)}</tbody>
          </table>
        </Panel>
      </Section>
      <ChartPanel title="O que já aconteceu" description="Faturamento dos meses lançados, para comparar com a projeção." height={220}>
        <Bar data={{ labels: history.slice(-24).map((m) => monthLabel(m.mes)), datasets: [charts.bar('Faturamento', history.slice(-24).map((m) => m.faturamento), c.revenue)] }} options={charts.options({ legend: false })} />
      </ChartPanel>
    </div>
  );
};

const ProjecoesPage = () => {
  const { scopeParams } = useSession();
  const { data, error, reload } = useLoad('/projections', scopeParams);
  if (error && !data) return <LoadError onRetry={reload}>{error}</LoadError>;
  if (!data) return <Loading label="Lendo o histórico…" />;
  if (data.meses.length === 0) return <EmptyState title="Ainda não dá para projetar" description="A projeção parte do que já aconteceu. Lance pelo menos um mês." action={<ButtonLink to="/resultado/meses" variant="primary">Lançar um mês</ButtonLink>} />;
  return <Projection history={data.meses} />;
};

export default ProjecoesPage;
