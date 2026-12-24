// Divisão do preço sugerido: custo, impostos, despesas de venda, estrutura e lucro.
export const GROUPS = [
  { id: 'lucro', label: 'Lucro', nature: 'profit', keys: ['margem_lucro'] },
  { id: 'estrutura', label: 'Estrutura', detail: 'custo fixo, folha e pró-labore', nature: 'cost', keys: ['despesas_fixas', 'salarios', 'pro_labore'] },
  { id: 'venda', label: 'Despesas de venda', nature: 'sell', keys: ['comissao', 'propaganda', 'frete', 'inadimplencia', 'custo_financeiro', 'desconto_a_vista'] },
  { id: 'tributos', label: 'Impostos da venda', nature: 'tax', keys: ['icms', 'difal', 'pis', 'cofins', 'ir_csll'] },
  { id: 'custo', label: 'Custo da ficha técnica', nature: 'buy', keys: [] },
];

/** Linha do markup → campo do canal. As que faltam aqui são rateio (calculadas). */
export const FIELD_BY_ENCARGO = {
  icms: 'icms_out_percent', difal: 'difal_out_percent', pis: 'pis_out_percent', cofins: 'cofins_out_percent',
  ir_csll: 'ir_csll_percent', comissao: 'commission_percent', propaganda: 'marketing_percent', frete: 'freight_percent',
  inadimplencia: 'default_rate_percent', custo_financeiro: 'financial_cost_percent',
  desconto_a_vista: 'cash_discount_percent', margem_lucro: 'profit_margin_percent',
};

/** Nome curto de cada campo que se pode mudar num preço. */
export const FIELD_LABEL = {
  profit_margin_percent: 'Lucro', sales_target: 'Meta de venda', fixed_cost_share_percent: 'Custo fixo pago pelo canal',
  prolabore_share_percent: 'Pró-labore pago pelo canal', payroll_share_percent: 'Folha paga pelo canal',
  icms_out_percent: 'ICMS', difal_out_percent: 'DIFAL', pis_out_percent: 'PIS', cofins_out_percent: 'COFINS', ir_csll_percent: 'IR e CSLL',
  commission_percent: 'Comissão', marketing_percent: 'Propaganda', freight_percent: 'Frete', default_rate_percent: 'Inadimplência',
  financial_cost_percent: 'Custo financeiro', cash_discount_percent: 'Desconto à vista',
};

/** As partes do preço, em R$ e em % do preço sugerido. */
export const composition = (m) => {
  const price = m.preco_venda_sugerido;
  return GROUPS.map((g) => {
    const items = m.encargos.filter((e) => g.keys.includes(e.key));
    const percent = g.id === 'custo' ? (m.preco_compra / price) * 100 : items.reduce((a, e) => a + e.percentual, 0);
    return { ...g, percent, value: (price * percent) / 100, items: items.filter((e) => Math.abs(e.percentual) > 0.0001) };
  });
};

/** Soma dos encargos sem o lucro: o que o preço precisa cobrir além do custo. */
export const chargesWithoutProfit = (m) => m.encargos.filter((e) => e.key !== 'margem_lucro').reduce((a, e) => a + (e.percentual ?? 0), 0);
