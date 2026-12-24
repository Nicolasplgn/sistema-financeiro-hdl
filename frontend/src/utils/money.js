// A natureza de cada dinheiro e a sua cor, igual em todas as telas.
export const NATURE = {
  revenue: { label: 'Faturamento', color: 'var(--m-revenue)', css: '--m-revenue' },
  tax: { label: 'Impostos', color: 'var(--m-tax)', css: '--m-tax' },
  buy: { label: 'Compras', color: 'var(--m-buy)', css: '--m-buy' },
  sell: { label: 'Despesas de venda', color: 'var(--m-sell)', css: '--m-sell' },
  cost: { label: 'Despesas', color: 'var(--m-cost)', css: '--m-cost' },
  profit: { label: 'Lucro', color: 'var(--m-profit)', css: '--m-profit' },
  loss: { label: 'Prejuízo', color: 'var(--m-loss)', css: '--m-loss' },
};

/** Caminho do dinheiro de um período (totais do servidor): do faturamento ao que sobra na operação. */
export const moneyPath = (t) => [
  { id: 'impostos', label: 'Impostos', nature: 'tax', value: t.impostos },
  { id: 'compras', label: 'Compras e custos', nature: 'buy', value: t.compras },
  { id: 'despesas', label: 'Despesas', nature: 'cost', value: t.despesas },
  { id: 'operacao', label: t.operacao >= 0 ? 'Sobrou na operação' : 'Faltou na operação', nature: t.operacao >= 0 ? 'profit' : 'loss', value: t.operacao },
];
