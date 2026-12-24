// Quanto vai ter no caixa em cada dia. Em degraus, porque o saldo só muda no dia
// em que o dinheiro entra ou sai; o dia mais baixo vem marcado com o valor.
import React, { useMemo } from 'react';
import { Line } from 'react-chartjs-2';
import { useCharts } from '../../utils/charts';
import { brl, brl0 } from '../../utils/format';
import { dayText } from '../../utils/dates';

const lowestOf = (dias) => dias.reduce((low, d) => (d.saldo < low.saldo ? d : low));

const ForecastChart = ({ dias, height = 220 }) => {
  const charts = useCharts();
  const lowest = lowestOf(dias);
  const index = dias.indexOf(lowest);

  const mark = useMemo(() => ({
    id: 'menor-dia',
    afterDatasetsDraw(chart) {
      const point = chart.getDatasetMeta(0).data[index];
      if (!point) return;
      const { ctx, chartArea } = chart;
      const right = point.x > chartArea.left + chartArea.width * 0.8;
      const left = point.x < chartArea.left + chartArea.width * 0.15;
      ctx.save();
      ctx.fillStyle = lowest.saldo < 0 ? charts.color.loss : charts.color.profit;
      ctx.strokeStyle = charts.surface;
      ctx.lineWidth = 2;
      ctx.beginPath(); ctx.arc(point.x, point.y, 6, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
      ctx.font = "600 13px 'Archivo', system-ui, sans-serif";
      ctx.fillStyle = charts.ink;
      ctx.textAlign = right ? 'right' : left ? 'left' : 'center';
      ctx.fillText(`${dayText(lowest.dia)}: ${brl0(lowest.saldo)}`, point.x, point.y + 22);
      ctx.restore();
    },
  }), [index, lowest.dia, lowest.saldo, charts]);

  const options = useMemo(() => {
    const base = charts.options({ legend: false, tooltipLabel: (c) => {
      const d = dias[c.dataIndex];
      return [`No fim do dia: ${brl(d.saldo)}`, d.entra > 0 && `Entra: ${brl(d.entra)}`, d.sai > 0 && `Sai: ${brl(d.sai)}`].filter(Boolean);
    } });
    const high = Math.max(0, ...dias.map((d) => d.saldo));
    const low = Math.min(0, lowest.saldo);
    return {
      ...base,
      plugins: { ...base.plugins, tooltip: { ...base.plugins.tooltip, displayColors: false } },
      scales: {
        x: { ...base.scales.x, ticks: { ...base.scales.x.ticks, autoSkip: true, maxTicksLimit: 8, maxRotation: 0 } },
        // Espaço embaixo do dia mais baixo, para o valor escrito caber.
        y: { ...base.scales.y, suggestedMin: Math.min(low, lowest.saldo - (high - low) * 0.25), grid: { ...base.scales.y.grid, color: (c) => (c.tick?.value === 0 ? charts.ink2 : base.scales.y.grid.color) } },
      },
    };
  }, [charts, dias, lowest.saldo]);

  const data = {
    labels: dias.map((d) => dayText(d.dia)),
    datasets: [{
      label: 'Saldo', data: dias.map((d) => d.saldo), stepped: 'before', borderColor: charts.color.revenue, borderWidth: 2, pointRadius: 0, pointHoverRadius: 5, pointHoverBackgroundColor: charts.color.revenue,
      fill: { target: 'origin', above: `${charts.color.profit}26`, below: `${charts.color.loss}47` },
    }],
  };
  const label = `Previsão do caixa: começa em ${brl0(dias[0].saldo)}, o dia mais baixo é ${dayText(lowest.dia)}, com ${brl0(lowest.saldo)}, e termina em ${brl0(dias[dias.length - 1].saldo)}.`;
  return <div className="relative" style={{ height }}><Line key={charts.theme} data={data} options={options} plugins={[mark]} role="img" aria-label={label} /></div>;
};

export default ForecastChart;
