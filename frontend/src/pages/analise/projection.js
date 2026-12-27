// Contas da projeção de 12 meses, a partir do histórico lançado.
import { currentMonth, shiftMonth } from '../../utils/format';

export const SCENARIOS = { otimista: 5, realista: 0, pessimista: -10 };

/** Tendência mensal em % da média, por regressão linear. */
export const trendOf = (values) => {
  const n = values.length;
  if (n < 2) return 0;
  let sx = 0; let sy = 0; let sxy = 0; let sxx = 0;
  values.forEach((y, x) => { sx += x; sy += y; sxy += x * y; sxx += x * x; });
  const slope = (n * sxy - sx * sy) / (n * sxx - sx * sx);
  return sy ? (slope / (sy / n)) * 100 : 0;
};

const average = (list, key) => list.reduce((a, m) => a + m[key], 0) / list.length;
/** Novembro e dezembro vendem mais; janeiro e fevereiro, menos. */
const season = (key) => ({ 11: 1.15, 12: 1.15, 1: 0.85, 2: 0.85 }[Number(key.slice(5))] ?? 1);

export function project({ history, base, growth, costGrowth, seasonal }) {
  const last = history[history.length - 1];
  const source = base === 'ultimo' ? [last] : history.slice(-12);
  const revenue = average(source, 'faturamento');
  const expenses = average(source, 'despesas');
  const sold = source.reduce((a, m) => a + m.faturamento, 0);
  const rate = (key) => (sold > 0 ? source.reduce((a, m) => a + m[key], 0) / sold : 0);
  const taxRate = rate('impostos');
  const buyRate = rate('compras');
  // Começa no mês seguinte ao último lançado, ou no atual, se o histórico parou antes.
  const start = shiftMonth(last.mes, 1) > currentMonth() ? shiftMonth(last.mes, 1) : currentMonth();
  const months = Array.from({ length: 12 }, (_, i) => {
    const mes = shiftMonth(start, i);
    const at = (g) => revenue * (1 + g / 100) ** (i + 1) * (seasonal ? season(mes) : 1);
    const realista = at(growth);
    const despesas = expenses * (1 + costGrowth / 100) ** (i + 1);
    const impostos = realista * taxRate;
    const compras = realista * buyRate;
    return { mes, otimista: at(growth + SCENARIOS.otimista), realista, pessimista: at(growth + SCENARIOS.pessimista), impostos, compras, despesas, sobra: realista - impostos - compras - despesas };
  });
  const sum = (key) => months.reduce((a, m) => a + m[key], 0);
  return { months, revenue, expenses, taxRate, buyRate, meses_base: source.length, total: { faturamento: sum('realista'), impostos: sum('impostos'), compras: sum('compras'), despesas: sum('despesas'), operacao: sum('sobra') } };
}
