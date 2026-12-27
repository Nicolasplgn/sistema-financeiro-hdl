// O pedaço do ano que a pessoa está vendo: um mês, um trimestre ou o ano inteiro.
// As linhas vêm prontas do servidor, com um valor por mês; aqui só se soma o pedaço.
import { MONTHS_LONG, MONTHS_SHORT } from '../../utils/format';

export const MODES = [{ id: 'mes', label: 'Mês' }, { id: 'tri', label: 'Trimestre' }, { id: 'ano', label: 'Ano' }];

const ALL = MONTHS_SHORT.map((_, i) => i);
const sum = (values, idx) => idx.reduce((a, i) => a + (values[i] || 0), 0);
const quarter = (n) => [n * 3, n * 3 + 1, n * 3 + 2];

/** { mode, n, idx, name, inIt, short }: `name` cabe em título; `inIt`, no meio de uma frase ("em março"). */
export const periodOf = (mode, n, year) => {
  if (mode === 'ano') return { mode, n: 0, idx: ALL, name: `${year}`, inIt: `em ${year}`, short: `${year}` };
  if (mode === 'tri') return { mode, n, idx: quarter(n), name: `${n + 1}º trimestre de ${year}`, inIt: `no ${n + 1}º trimestre`, short: `${n + 1}º tri/${String(year).slice(2)}` };
  return { mode, n, idx: [n], name: `${MONTHS_LONG[n]} de ${year}`, inIt: `em ${MONTHS_LONG[n]}`, short: `${MONTHS_SHORT[n]}/${String(year).slice(2)}` };
};

/** Meses por extenso: "janeiro a novembro" quando são seguidos, "janeiro, março e maio" quando não. */
export const span = (idx) => {
  const names = idx.map((i) => MONTHS_LONG[i]);
  if (names.length > 2 && idx.at(-1) - idx[0] === idx.length - 1) return `${names[0]} a ${names.at(-1)}`;
  return names.length < 2 ? names.join('') : `${names.slice(0, -1).join(', ')} e ${names.at(-1)}`;
};

/** As mesmas linhas da DRE, com o total só dos meses pedidos. */
export const totalsIn = (lines, idx) => lines.map((l) => ({ ...l, total: sum(l.values, idx) }));

/** O ano anterior não diz quais meses têm dados: tem quem tem algum valor. */
export const monthsWith = (lines) => ALL.map((i) => lines.some((l) => Math.abs(l.values[i]) > 0.005));

/**
 * Com o que comparar. Só entram meses que existem dos dois lados: comparar 12 meses
 * com 8 mostraria um crescimento que não houve.
 * @returns [{ id, label, note, now: Map linha → valor, before: Map linha → valor }]
 */
export const comparisons = ({ period, year, lines, prevLines, has }) => {
  const hadBefore = monthsWith(prevLines);
  const map = (list, idx) => new Map(list.map((l) => [l.id, sum(l.values, idx)]));
  const out = [];
  if (period.mode !== 'ano') {
    const size = period.idx.length;
    const inYear = period.idx[0] > 0;
    const idx = period.idx.map((i) => (inYear ? i - size : i - size + 12));
    const from = inYear ? { list: lines, has } : { list: prevLines, has: hadBefore };
    // Trimestre pela metade contra trimestre inteiro não diz nada.
    if (idx.every((i) => from.has[i]) && period.idx.every((i) => has[i])) {
      const before = periodOf(period.mode, inYear ? period.n - 1 : period.mode === 'mes' ? 11 : 3, inYear ? year : year - 1);
      out.push({ id: 'antes', label: `Contra ${before.short}`, now: map(lines, period.idx), before: map(from.list, idx) });
    }
  }
  const common = period.idx.filter((i) => has[i] && hadBefore[i]);
  if (common.length > 0) {
    const partial = common.length < period.idx.filter((i) => has[i]).length;
    const cut = common.length < period.idx.filter((i) => hadBefore[i]).length;
    out.push({
      id: 'ano', label: `Contra ${period.mode === 'ano' ? year - 1 : periodOf(period.mode, period.n, year - 1).short}`,
      note: partial ? `A comparação com ${year - 1} usa só ${common.length === 1 ? 'o mês que existe' : `os ${common.length} meses que existem`} nos dois anos.` : cut ? `O valor de ${year - 1} soma os mesmos meses: ${span(common)}.` : null,
      now: map(lines, common), before: map(prevLines, common),
    });
  }
  return out;
};

/**
 * Quanto a linha cresceu ou encolheu, em %. Vale o tamanho dela: custo que passa de
 * −100 para −110 cresceu 10%. Sem base, ou quando troca de sinal, não há porcentagem.
 */
export const growth = (now, before) => (Math.abs(before) < 0.005 || (Math.abs(now) > 0.005 && Math.sign(now) !== Math.sign(before)) ? null : ((Math.abs(now) - Math.abs(before)) / Math.abs(before)) * 100);

/** Quanto mudou: { text, tone }. Custo que cresce é ruim, mesmo sendo "+". */
export const change = (now, before, isResult) => {
  if (Math.abs(before) < 0.005) return Math.abs(now) < 0.005 ? null : { text: 'não havia' };
  if (isResult && Math.sign(now) !== Math.sign(before) && Math.abs(now) > 0.005) return { text: now > 0 ? 'era prejuízo' : 'era lucro', tone: now > 0 ? 'pos' : 'neg' };
  const p = growth(now, before);
  if (p === null) return { text: 'trocou de sinal', tone: now > before ? 'pos' : 'neg' };
  if (Math.abs(p) < 0.05) return { text: 'igual' };
  const size = Math.abs(p) >= 1000 ? `${Math.round(Math.abs(now / before))} vezes` : `${Math.abs(p).toLocaleString('pt-BR', { minimumFractionDigits: 1, maximumFractionDigits: 1 })}%`;
  return { text: `${p > 0 ? '+' : '−'}${size}`, tone: now > before ? 'pos' : 'neg' };
};

/** Linhas do quadro que abre a DRE. Cada uma abre nas linhas da DRE que a formam. */
const SUMMARY = [
  { id: 'receita_bruta', label: 'Receita bruta', nature: 'revenue', total: true },
  { id: 'deducoes', label: 'Impostos sobre vendas', nature: 'tax' },
  { id: 'receita_liquida', label: 'Receita líquida', nature: 'revenue', total: true },
  { id: 'custos', label: 'Custo do que vendeu', nature: 'buy' },
  { id: 'lucro_bruto', label: 'Lucro bruto', nature: 'profit', total: true },
  { id: 'desp_pessoal', label: 'Pessoal', nature: 'cost' },
  { id: 'outras_despesas', label: 'Outras despesas', nature: 'cost', parts: ['desp_comerciais', 'desp_administrativas', 'desp_tributarias', 'desp_nao_detalhadas'] },
  { id: 'resultado_financeiro', label: 'Resultado financeiro', nature: 'cost' },
  { id: 'outros_resultados', label: 'Outras receitas', nature: 'profit', optional: true },
  { id: 'tributos_lucro', label: 'Impostos sobre o lucro', nature: 'tax' },
  { id: 'lucro_liquido', label: 'Lucro líquido', nature: 'profit', total: true, result: true },
];

/** A cor diz a natureza do dinheiro; o que virou ganho ou perda muda de cor. */
const natureOf = (row, value) => (row.nature === 'profit' ? (value < 0 ? 'loss' : 'profit') : row.nature === 'cost' && value > 0 ? 'profit' : row.nature);

/** Linhas com posição na cascata: cada valor começa onde o anterior parou. */
export const cascade = (lines) => {
  const byId = new Map(lines.map((l) => [l.id, l]));
  let running = 0;
  const rows = SUMMARY.map((row) => {
    const parts = (row.parts ? row.parts.map((id) => byId.get(id)) : lines.filter((l) => l.kind === 'item' && l.parent === row.id)).filter((l) => l && Math.abs(l.total) > 0.005);
    const value = row.parts ? row.parts.reduce((a, id) => a + (byId.get(id)?.total ?? 0), 0) : byId.get(row.id)?.total ?? 0;
    const from = row.total ? 0 : running;
    running = row.total ? value : running + value;
    let at = from;
    const nature = natureOf(row, value);
    return { ...row, nature, value, from, to: running, parts: parts.map((l) => { const start = at; at += l.total; return { line: l, from: start, to: at }; }) };
  }).filter((r) => !r.optional || Math.abs(r.value) > 0.005);
  const points = rows.flatMap((r) => [r.from, r.to]);
  return { rows, low: Math.min(0, ...points), high: Math.max(0, ...points) };
};
