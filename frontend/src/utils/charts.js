import { useMemo } from 'react';
import {
  BarElement, CategoryScale, Chart as ChartJS, Filler, Legend, LinearScale, LineElement, PointElement, Tooltip,
} from 'chart.js';
import { isPrinting, useTheme } from '../hooks/useTheme';
import { NATURE } from './money';
import { brl, brlShort, pct } from './format';

ChartJS.register(CategoryScale, LinearScale, PointElement, LineElement, BarElement, Tooltip, Legend, Filler);
ChartJS.defaults.font.family = "'Archivo', system-ui, sans-serif";
ChartJS.defaults.animation.duration = window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : 350;

const cssVar = (name) => getComputedStyle(document.documentElement).getPropertyValue(name).trim();

const build = () => {
  const ink = cssVar('--ink');
  const ink2 = cssVar('--ink-2');
  const line = cssVar('--line');
  const surface = cssVar('--surface');
  const color = Object.fromEntries(Object.entries(NATURE).map(([k, n]) => [k, cssVar(n.css)]));

  /** Opções comuns: uma escala só, grade discreta, valor ao passar o mouse. */
  const options = ({ stacked = false, percent = false, legend = true, horizontal = false, max, tooltipLabel } = {}) => {
    const format = (v) => (percent ? pct(v, 1) : brl(v));
    const valueAxis = {
      stacked, max, beginAtZero: true, grid: { color: line, drawTicks: false }, border: { display: false },
      ticks: { color: ink2, padding: 8, maxTicksLimit: 6, callback: (v) => (percent ? `${Number(v).toLocaleString('pt-BR')}%` : brlShort(v)) },
    };
    const nameAxis = { stacked, grid: { display: false }, border: { color: line }, ticks: { color: ink2, autoSkip: false } };
    return {
      responsive: true,
      maintainAspectRatio: false,
      ...(isPrinting() && { animation: false }), // o papel sai na hora: não dá tempo de animar
      indexAxis: horizontal ? 'y' : 'x',
      interaction: { mode: 'index', intersect: false, axis: horizontal ? 'y' : 'x' },
      plugins: {
        legend: { display: legend, position: 'top', align: 'start', labels: { color: ink, usePointStyle: true, pointStyle: 'rectRounded', boxWidth: 10, boxHeight: 10, padding: 16, font: { size: 13 } } },
        tooltip: {
          backgroundColor: surface, titleColor: ink, bodyColor: ink, borderColor: cssVar('--line-strong'), borderWidth: 1, padding: 12, cornerRadius: 8, boxPadding: 6, usePointStyle: true,
          titleFont: { size: 13, weight: '600' }, bodyFont: { size: 13 },
          callbacks: { label: tooltipLabel ?? ((c) => `${c.dataset.label}: ${format(c.raw)}`) },
        },
      },
      scales: horizontal ? { x: valueAxis, y: nameAxis } : { x: nameAxis, y: valueAxis },
    };
  };

  /** Barra: fina, ponta arredondada e 2px de respiro entre as partes empilhadas. */
  const bar = (label, data, fill, extra = {}) => ({
    label, data, backgroundColor: fill, borderColor: surface, borderWidth: extra.stack ? { top: 2 } : 0, borderSkipped: false, borderRadius: extra.stack ? 0 : 4, maxBarThickness: 36, categoryPercentage: 0.72, barPercentage: 0.92, ...extra,
  });
  const lineSeries = (label, data, stroke, extra = {}) => ({
    label, data, borderColor: stroke, backgroundColor: stroke, borderWidth: 2, pointRadius: 4, pointHoverRadius: 6, pointBorderColor: surface, pointBorderWidth: 2, tension: 0, spanGaps: true, ...extra,
  });

  return { ink, ink2, surface, color, options, bar, line: lineSeries };
};

/** Cores e opções dos gráficos no tema atual (refeitas quando o tema muda). */
export const useCharts = () => {
  const { theme } = useTheme();
  // build() lê as variáveis CSS, que mudam com o tema: por isso ele entra como chave.
  return useMemo(() => ({ theme, ...build() }), [theme]);
};
