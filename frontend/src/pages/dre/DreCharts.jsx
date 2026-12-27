// Gráficos do ano inteiro: cascata do resultado, margens e despesas.
import React from 'react';
import { Bar, Line } from 'react-chartjs-2';
import ChartPanel from '../../components/charts/ChartPanel';
import RankBars from '../../components/charts/RankBars';
import { Section } from '../../components/ui';
import { useCharts } from '../../utils/charts';
import { brl, MONTHS_SHORT } from '../../utils/format';

/** Cascata: da receita bruta ao lucro líquido. A cor é a natureza do dinheiro. */
const WaterfallChart = ({ byId }) => {
  const charts = useCharts();
  const c = charts.color;
  const signed = (v, minus) => (v >= 0 ? c.profit : minus);
  const steps = [
    { label: 'Receita bruta', value: byId.receita_bruta, total: true, color: c.revenue },
    { label: 'Deduções', value: byId.deducoes, color: c.tax },
    { label: 'Custo das vendas', value: byId.custos, color: c.buy },
    { label: 'Despesas', value: byId.despesas, color: c.cost },
    { label: 'Financeiro', value: byId.resultado_financeiro, color: signed(byId.resultado_financeiro, c.cost) },
    { label: 'Outras receitas', value: byId.outros_resultados, color: signed(byId.outros_resultados, c.cost) },
    { label: 'IR e CSLL', value: byId.tributos_lucro, color: c.tax },
    { label: 'Lucro líquido', value: byId.lucro_liquido, total: true, color: byId.lucro_liquido >= 0 ? c.profit : c.loss },
  ];
  let running = 0;
  const bars = steps.map((s) => {
    if (s.total) { running = s.value; return [0, s.value]; }
    const start = running;
    running += s.value;
    return [start, running];
  });
  const options = charts.options({ legend: false, tooltipLabel: (x) => brl(steps[x.dataIndex].value) });
  options.scales.x.ticks.maxRotation = 40;
  return (
    <ChartPanel title="Do faturamento ao lucro" description="O que cada etapa da DRE tira ou soma no ano." height={320}>
      <Bar data={{ labels: steps.map((s) => s.label), datasets: [charts.bar('Resultado', bars, steps.map((s) => s.color), { maxBarThickness: 60 })] }} options={options} />
    </ChartPanel>
  );
};

/** O que resta da receita líquida depois de cada etapa. */
const MarginsChart = ({ lineById, idx }) => {
  const charts = useCharts();
  const c = charts.color;
  const margin = (id) => idx.map((i) => (lineById.receita_liquida.values[i] ? (lineById[id].values[i] / lineById.receita_liquida.values[i]) * 100 : null));
  return (
    <ChartPanel title="Margens mês a mês" description="Quanto resta da receita líquida depois dos custos, das despesas e de tudo." height={320}>
      <Line
        data={{ labels: idx.map((i) => MONTHS_SHORT[i]), datasets: [charts.line('Margem bruta', margin('lucro_bruto'), c.buy), charts.line('Margem operacional (EBIT)', margin('resultado_operacional'), c.cost), charts.line('Margem líquida', margin('lucro_liquido'), c.profit)] }}
        options={charts.options({ percent: true })}
      />
    </ChartPanel>
  );
};

const EXPENSES = [['desp_pessoal', 'Pessoal'], ['desp_administrativas', 'Administrativas e gerais'], ['desp_comerciais', 'Comerciais'], ['desp_tributarias', 'Tributárias'], ['desp_financeiras', 'Financeiras'], ['desp_nao_detalhadas', 'Sem conta detalhada']];

const DreCharts = ({ lineById, byId, monthsWithData, year }) => {
  const idx = MONTHS_SHORT.map((_, i) => i).filter((i) => monthsWithData[i]);
  const expenses = EXPENSES.map(([id, label]) => ({ id, label, value: -(lineById[id]?.total || 0) })).filter((e) => e.value > 0.005).sort((a, b) => b.value - a.value);
  if (idx.length === 0) return null;
  return (
    <div className="space-y-10">
      <div className="grid gap-4 xl:grid-cols-2">
        <WaterfallChart byId={byId} />
        <MarginsChart lineById={lineById} idx={idx} />
      </div>
      <Section title={`Para onde foram as despesas de ${year}`}><div className="grid gap-x-10 lg:grid-cols-2"><RankBars nature="cost" items={expenses} empty="Sem despesas no ano." /></div></Section>
    </div>
  );
};

export default DreCharts;
