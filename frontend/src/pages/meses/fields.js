// Campos de um mês (colunas de monthly_entries) e as contas da tela. As mesmas
// regras de backend/services/finance/totals.js, para o resumo acompanhar a digitação.
export const REVENUES = [
  { key: 'revenue_resale', label: 'Revenda de mercadorias' },
  { key: 'revenue_product', label: 'Venda de produção própria' },
  { key: 'revenue_service', label: 'Prestação de serviços' },
  { key: 'revenue_rent', label: 'Aluguéis' },
];

/** `rare`: só aparece se tiver valor ou ao pedir todos os impostos. */
export const TAXES = [
  { key: 'tax_icms', label: 'ICMS', simples: 'DAS do Simples Nacional' },
  { key: 'tax_pis', label: 'PIS' },
  { key: 'tax_cofins', label: 'COFINS' },
  { key: 'tax_iss', label: 'ISS' },
  { key: 'tax_irpj', label: 'IRPJ' },
  { key: 'tax_csll', label: 'CSLL' },
  { key: 'tax_difal', label: 'DIFAL', rare: true },
  { key: 'tax_additional_irpj', label: 'Adicional de IRPJ', rare: true },
  { key: 'tax_fust', label: 'FUST', rare: true },
  { key: 'tax_funtell', label: 'FUNTTEL', rare: true },
];

export const COSTS = [
  { key: 'purchases_total', label: 'Compras e custos', hint: 'Mercadoria, matéria-prima e frete de compra' },
  { key: 'expenses_total', label: 'Despesas', hint: 'Folha, aluguel, energia, contador e o que mais mantém a empresa' },
];

export const OUTSIDE = [
  { key: 'revenue_other', label: 'Outras receitas', hint: 'Juros recebidos, venda de um bem. Entram no lucro líquido, não na operação' },
  { key: 'patrimonial_movements', label: 'Saídas de capital', hint: 'Parcelas de empréstimo, dívidas antigas, retiradas. Não mexem no lucro' },
];

const ALL = [...REVENUES, ...TAXES, ...COSTS, ...OUTSIDE];

export const valuesOf = (entry) => Object.fromEntries(ALL.map((f) => [f.key, Number(entry?.[f.key] || 0)]));

const sum = (values, fields) => fields.reduce((a, f) => a + (values[f.key] || 0), 0);

export const totalsOf = (v) => {
  const faturamento = sum(v, REVENUES);
  const impostos = sum(v, TAXES);
  const compras = v.purchases_total || 0;
  const despesas = v.expenses_total || 0;
  const operacao = faturamento - impostos - compras - despesas;
  return { faturamento, impostos, compras, despesas, operacao, outras_receitas: v.revenue_other || 0, lucro_liquido: operacao + (v.revenue_other || 0), saidas_capital: v.patrimonial_movements || 0 };
};
