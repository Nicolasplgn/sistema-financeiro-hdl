// Análise de um período livre: indicadores, gráficos, cada imposto, mês a mês,
// contas principais e ranking. Vale para uma empresa ou para o grupo.
import React, { useState } from 'react';
import { Bar, Line } from 'react-chartjs-2';
import { FileSpreadsheet, MessageCircle, Printer } from 'lucide-react';
import { Link } from 'react-router-dom';
import { toast } from 'sonner';
import { useSession } from '../../app/SessionContext';
import { useLoad } from '../../hooks/useLoad';
import { useCharts } from '../../utils/charts';
import { compareText } from '../../utils/compare';
import { Button, ButtonLink, EmptyState, Figures, Input, Loading, LoadError, Panel, Section, Segmented } from '../../components/ui';
import ChartPanel from '../../components/charts/ChartPanel';
import TaxMultiples from '../../components/charts/TaxMultiples';
import RunningNote from '../../components/RunningNote';
import RankBars from '../../components/charts/RankBars';
import { brl, brl0, currentMonth, money, monthLabel, monthName, pct, shiftMonth } from '../../utils/format';

const readPeriod = () => {
  try {
    const p = JSON.parse(sessionStorage.getItem('rc_period'));
    if (p?.from && p?.to) return p;
  } catch { /* período guardado inválido: usa o ano atual */ }
  const y = currentMonth().slice(0, 4);
  return { from: `${y}-01`, to: `${y}-12` };
};

/** Cor da conta: a natureza do dinheiro, como no resto do sistema. */
const natureOf = (c) => {
  const cat = String(c.categoria ?? '').toUpperCase();
  if (c.tipo === 'REVENUE') return 'revenue';
  if (c.linha) return c.linha === 'custo_vendas' ? 'buy' : /^(ded_|irpj|csll)/.test(c.linha) ? 'tax' : 'cost';
  if (/CPV|COMPRA|CUSTO/.test(cat)) return 'buy';
  if (/ICMS|DAS|PIS|COFINS|ISS|IRPJ|CSLL|DIFAL|FUST|FUNTTEL|IMPOSTO|TRIBUTO/.test(cat) && !/OPERACIONA/.test(cat)) return 'tax';
  return 'cost';
};

const Accounts = ({ contas }) => {
  const [type, setType] = useState('EXPENSE');
  const [all, setAll] = useState(false);
  const items = contas.filter((c) => (c.tipo === 'REVENUE') === (type === 'REVENUE')).map((c, i) => ({ id: `${c.nome}-${i}`, label: c.nome, detail: c.categoria && c.categoria !== c.nome ? c.categoria.replace(' (Balancete)', '') : null, value: c.total, nature: natureOf(c) }));
  const total = items.reduce((a, i) => a + i.value, 0);
  return (
    <ChartPanel
      height={null}
      title={type === 'REVENUE' ? 'Maiores contas de entrada' : 'Maiores contas de saída'}
      description="Do detalhamento dos meses. Meses sem detalhamento não entram aqui."
      actions={<Segmented label="Tipo de conta" value={type} onChange={(v) => { setType(v); setAll(false); }} items={[{ id: 'EXPENSE', label: 'Saídas' }, { id: 'REVENUE', label: 'Entradas' }]} />}
    >
      <RankBars nature={type === 'REVENUE' ? 'revenue' : 'cost'} items={all ? items : items.slice(0, 8)} total={total} empty="Nenhuma conta detalhada no período. O balancete traz todas de uma vez." />
      {items.length > 8 && <Button size="sm" className="mt-4 print:hidden" onClick={() => setAll(!all)}>{all ? 'Mostrar só as maiores' : `Ver todas as ${items.length}`}</Button>}
    </ChartPanel>
  );
};

const Report = ({ data, group }) => {
  const charts = useCharts();
  const [unit, setUnit] = useState('valor');
  const { meses, total: t, anterior, tributos } = data;
  const c = charts.color;
  const labels = meses.map((m) => monthLabel(m.mes));
  const prevLabel = `${Number(data.de.slice(0, 4)) - 1}`;
  const versus = (key) => (anterior ? compareText(t[key], anterior.total[key], prevLabel) : null);
  const taxes = tributos.map((x) => ({ ...x, total: t.tributos[x.id], values: meses.map((m) => ({ mes: m.mes, value: m.tributos[x.id] })) })).filter((x) => x.total > 0.005);
  const share = (m, key) => (m.faturamento > 0 ? (m[key] / m.faturamento) * 100 : null);
  const outflow = (key) => meses.map((m) => (unit === 'valor' ? m[key] : share(m, key)));

  return (
    <div className="space-y-10 print:space-y-4">
      <RunningNote months={meses.filter((m) => m.parcial).map((m) => m.mes)} />
      <Figures items={[
        { label: 'Faturamento', value: brl0(t.faturamento), hint: versus('faturamento') },
        { label: 'Impostos', value: brl0(t.impostos), hint: `${pct(t.carga_tributaria, 1)} do faturamento` },
        { label: 'Compras e despesas', value: brl0(t.compras + t.despesas), hint: anterior ? compareText(t.compras + t.despesas, anterior.total.compras + anterior.total.despesas, prevLabel) : `${pct(t.faturamento > 0 ? ((t.compras + t.despesas) / t.faturamento) * 100 : null, 1)} do faturamento` },
        { label: 'Sobra da operação', value: brl0(t.operacao), tone: t.operacao < 0 ? 'neg' : undefined, hint: versus('operacao') ?? `margem de ${pct(t.margem_operacao, 1)}` },
        { label: 'Lucro líquido', value: brl0(t.lucro_liquido), tone: t.lucro_liquido < 0 ? 'neg' : undefined, hint: versus('lucro_liquido') ?? `com ${brl0(t.outras_receitas)} de outras receitas` },
        { label: 'Saídas de capital', value: brl0(t.saidas_capital), hint: 'fora do resultado', title: 'Parcelas de empréstimo, dívidas antigas e retiradas: saem do caixa, mas não são despesa.' },
      ]}
      />

      <div className="grid gap-4 lg:grid-cols-2 print:grid-cols-2 print:gap-2">
        <ChartPanel title="Quanto vendeu e quanto sobrou" description="Sobra da operação: faturamento menos impostos, compras e despesas.">
          <Bar data={{ labels, datasets: [charts.bar('Faturamento', meses.map((m) => m.faturamento), c.revenue), charts.bar('Sobra da operação', meses.map((m) => m.operacao), meses.map((m) => (m.operacao < 0 ? c.loss : c.profit)), { legendColor: c.profit })] }} options={charts.options()} />
        </ChartPanel>
        <ChartPanel
          title="Para onde foi o dinheiro de cada mês"
          actions={<Segmented label="Unidade" value={unit} onChange={setUnit} items={[{ id: 'valor', label: 'Em reais' }, { id: 'parte', label: '% da venda' }]} />}
        >
          <Bar
            data={{ labels, datasets: [charts.bar('Impostos', outflow('impostos'), c.tax, { stack: 's' }), charts.bar('Compras', outflow('compras'), c.buy, { stack: 's' }), charts.bar('Despesas', outflow('despesas'), c.cost, { stack: 's' })] }}
            options={charts.options({ stacked: true, percent: unit === 'parte' })}
          />
        </ChartPanel>
        <ChartPanel title="Margem mês a mês" description="Quanto sobrou de cada R$ 100 vendidos, na operação." height={220}>
          <Line data={{ labels, datasets: [charts.line('Margem da operação', meses.map((m) => m.margem_operacao), c.profit)] }} options={charts.options({ percent: true, legend: false })} />
        </ChartPanel>
        <ChartPanel title="Peso dos impostos" description="Impostos sobre o faturamento de cada mês." height={220}>
          <Line data={{ labels, datasets: [charts.line('Carga tributária', meses.map((m) => m.carga_tributaria), c.tax)] }} options={charts.options({ percent: true, legend: false })} />
        </ChartPanel>
      </div>

      <Section title="Cada imposto, mês a mês" description={`${brl(t.impostos)} no período. Cada gráfico tem a sua própria escala.`}>
        {taxes.length === 0 ? <p className="text-ink-2">Nenhum imposto lançado no período.</p> : (
          <div className="space-y-4">
            <TaxMultiples taxes={taxes} />
            <Panel padded={false} className="overflow-x-auto print:overflow-visible print:break-inside-avoid">
              <table className="list" style={{ minWidth: 220 + meses.length * 100 }}>
                <thead><tr><th>Imposto</th>{meses.map((m) => <th key={m.mes} className="r">{monthLabel(m.mes)}</th>)}<th className="r">Total</th></tr></thead>
                <tbody>{taxes.map((x) => <tr key={x.id}><td className="font-semibold">{x.label}</td>{x.values.map((v) => <td key={v.mes} className="r num">{v.value > 0 ? money(v.value) : '–'}</td>)}<td className="r num font-semibold">{money(x.total)}</td></tr>)}</tbody>
                <tfoot><tr><td>Total</td>{meses.map((m) => <td key={m.mes} className="r num">{money(m.impostos)}</td>)}<td className="r num">{money(t.impostos)}</td></tr></tfoot>
              </table>
            </Panel>
          </div>
        )}
      </Section>

      <Section title="Mês a mês" description={group ? undefined : <span className="print:hidden">Clique em um mês para abrir os lançamentos.</span>}>
        <Panel padded={false} className="overflow-x-auto print:overflow-visible">
          <table className="list min-w-[1000px]">
            <thead><tr><th>Mês</th><th className="r">Faturamento</th><th className="r">Impostos</th><th className="r">Compras</th><th className="r">Despesas</th><th className="r">Sobra da operação</th><th className="r">Margem</th><th className="r">Outras receitas</th><th className="r">Lucro líquido</th></tr></thead>
            <tbody>
              {meses.map((m) => (
                <tr key={m.mes}>
                  <td className="font-semibold whitespace-nowrap">{group ? monthName(m.mes, { capital: true }) : <Link className="underline underline-offset-4 print:no-underline" to={`/resultado/meses/${m.mes}`}>{monthName(m.mes, { capital: true })}</Link>}</td>
                  <td className="r num">{money(m.faturamento)}</td><td className="r num">{money(m.impostos)}</td><td className="r num">{money(m.compras)}</td><td className="r num">{money(m.despesas)}</td>
                  <td className={`r num font-semibold ${m.operacao < 0 ? 'text-neg' : ''}`}>{money(m.operacao)}</td><td className="r num">{pct(m.margem_operacao, 1)}</td><td className="r num">{money(m.outras_receitas)}</td><td className={`r num ${m.lucro_liquido < 0 ? 'text-neg' : ''}`}>{money(m.lucro_liquido)}</td>
                </tr>
              ))}
            </tbody>
            <tfoot><tr><td>Total</td><td className="r num">{money(t.faturamento)}</td><td className="r num">{money(t.impostos)}</td><td className="r num">{money(t.compras)}</td><td className="r num">{money(t.despesas)}</td><td className="r num">{money(t.operacao)}</td><td className="r num">{pct(t.margem_operacao, 1)}</td><td className="r num">{money(t.outras_receitas)}</td><td className="r num">{money(t.lucro_liquido)}</td></tr></tfoot>
          </table>
        </Panel>
      </Section>

      <div className="grid gap-4 lg:grid-cols-2 print:grid-cols-2 print:gap-2 items-start">
        <Accounts contas={data.contas} />
        <div className="grid gap-4">
          <ChartPanel height={null} title="Maiores clientes"><RankBars nature="revenue" items={data.ranking.clientes.map((x) => ({ label: x.nome, value: x.total }))} empty="Escolha o cliente nas entradas do detalhamento do mês para ver o ranking." /></ChartPanel>
          <ChartPanel height={null} title="Maiores fornecedores"><RankBars nature="buy" items={data.ranking.fornecedores.map((x) => ({ label: x.nome, value: x.total }))} empty="Escolha o fornecedor nas saídas do detalhamento do mês para ver o ranking." /></ChartPanel>
        </div>
      </div>
    </div>
  );
};

const AnalisePage = () => {
  const { scopeParams, groupId, company, groups } = useSession();
  const [period, setPeriodState] = useState(readPeriod);
  const { data, error, reload } = useLoad(period.from <= period.to ? '/analysis' : null, { ...scopeParams, ...period });
  const setPeriod = (p) => { sessionStorage.setItem('rc_period', JSON.stringify(p)); setPeriodState(p); };
  const now = currentMonth();
  const year = Number(now.slice(0, 4));
  const presets = [
    { id: 'ano', label: 'Este ano', from: `${year}-01`, to: `${year}-12` },
    { id: 'doze', label: 'Últimos 12 meses', from: shiftMonth(now, -11), to: now },
    { id: 'anterior', label: 'Ano passado', from: `${year - 1}-01`, to: `${year - 1}-12` },
  ];
  const active = presets.find((p) => p.from === period.from && p.to === period.to)?.id;
  const name = groupId ? groups.find((g) => g.id === groupId)?.name : company?.trade_name || company?.name;
  const hasData = data?.meses.length > 0;

  const whatsapp = () => {
    const t = data.total;
    const text = [`*${name}*`, `${monthName(data.meses[0].mes, { capital: true })} a ${monthName(data.meses[data.meses.length - 1].mes)}`, '', `Faturamento: ${brl(t.faturamento)}`, `Impostos: ${brl(t.impostos)} (${pct(t.carga_tributaria, 1)})`, `Compras: ${brl(t.compras)}`, `Despesas: ${brl(t.despesas)}`, `Sobra da operação: ${brl(t.operacao)} (${pct(t.margem_operacao, 1)})`, `Lucro líquido: ${brl(t.lucro_liquido)}`].join('\n');
    window.open(`https://api.whatsapp.com/send?text=${encodeURIComponent(text)}`, '_blank', 'noopener');
  };
  // A biblioteca de Excel é grande: só é baixada quando alguém exporta.
  const excel = () => import('./analiseExcel').then((m) => m.exportAnalysis({ data, name })).catch(() => toast.error('Não foi possível gerar o Excel.'));

  return (
    <div className="space-y-6">
      <div className="hidden print:block"><p className="text-lg font-heavy">{name}</p><p>Análise de {monthName(period.from)} a {monthName(period.to)}</p></div>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-3 print:hidden">
        <Segmented label="Período" value={active} onChange={(id) => { const p = presets.find((x) => x.id === id); setPeriod({ from: p.from, to: p.to }); }} items={presets} />
        <div className="flex items-center gap-2 w-full sm:w-auto">
          <Input type="month" aria-label="Mês inicial" value={period.from} onChange={(e) => e.target.value && setPeriod({ ...period, from: e.target.value })} className="!min-w-0 !flex-1 sm:!flex-none sm:!w-[184px] !h-10 !px-2 sm:!px-3" />
          <span className="text-ink-2">a</span>
          <Input type="month" aria-label="Mês final" value={period.to} onChange={(e) => e.target.value && setPeriod({ ...period, to: e.target.value })} className="!min-w-0 !flex-1 sm:!flex-none sm:!w-[184px] !h-10 !px-2 sm:!px-3" />
        </div>
        <div className="flex flex-wrap gap-2 sm:ml-auto">
          <Button icon={FileSpreadsheet} disabled={!hasData} onClick={excel}>Excel</Button>
          <Button icon={Printer} disabled={!hasData} onClick={() => window.print()}>PDF</Button>
          <Button icon={MessageCircle} disabled={!hasData} onClick={whatsapp}>WhatsApp</Button>
        </div>
      </div>
      {period.from > period.to ? <p className="text-neg">O mês inicial vem depois do final.</p>
        : error && !data ? <LoadError onRetry={reload}>{error}</LoadError>
          : !data ? <Loading label="Somando o período…" />
            : hasData ? <Report data={data} group={Boolean(groupId)} />
              : <EmptyState title="Nenhum mês lançado neste período" description="Escolha outro período ou lance os meses que faltam." action={!groupId && <ButtonLink to="/resultado/meses" variant="primary">Lançar um mês</ButtonLink>} />}
    </div>
  );
};

export default AnalisePage;
