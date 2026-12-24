'use strict';

/**
 * Onde cada categoria aparece no resultado. A categoria guarda só o id da linha
 * (coluna `dre_line`); daqui sai a coluna do mês (monthly_entries) em que o valor
 * soma. É esta tabela que faz uma conta do Caixa e um total digitado caírem no
 * mesmo lugar da DRE.
 */

const LINES = Object.freeze([
    { id: 'rec_produtos', type: 'REVENUE', column: 'revenue_product', group: 'Vendas', label: 'Venda de produção própria' },
    { id: 'rec_mercadorias', type: 'REVENUE', column: 'revenue_resale', group: 'Vendas', label: 'Revenda de mercadorias' },
    { id: 'rec_servicos', type: 'REVENUE', column: 'revenue_service', group: 'Vendas', label: 'Prestação de serviços' },
    { id: 'rec_alugueis', type: 'REVENUE', column: 'revenue_rent', group: 'Vendas', label: 'Aluguéis recebidos' },
    { id: 'rec_financeiras', type: 'REVENUE', column: 'revenue_other', group: 'Fora da venda', label: 'Receitas financeiras' },
    { id: 'outras_receitas', type: 'REVENUE', column: 'revenue_other', group: 'Fora da venda', label: 'Outras receitas' },
    { id: 'capital', type: 'REVENUE', column: null, group: 'Fora do resultado', label: 'Só mexe no caixa (empréstimo, aporte)' },

    { id: 'custo_vendas', type: 'EXPENSE', column: 'purchases_total', group: 'Compras', label: 'Custo do que é vendido' },
    { id: 'desp_pessoal', type: 'EXPENSE', column: 'expenses_total', group: 'Despesas', label: 'Despesas com pessoal' },
    { id: 'desp_comerciais', type: 'EXPENSE', column: 'expenses_total', group: 'Despesas', label: 'Despesas comerciais' },
    { id: 'desp_administrativas', type: 'EXPENSE', column: 'expenses_total', group: 'Despesas', label: 'Despesas administrativas e gerais' },
    { id: 'desp_tributarias', type: 'EXPENSE', column: 'expenses_total', group: 'Despesas', label: 'Taxas, IPTU e alvarás' },
    { id: 'desp_financeiras', type: 'EXPENSE', column: 'expenses_total', group: 'Despesas', label: 'Despesas financeiras' },
    { id: 'ded_icms', type: 'EXPENSE', column: 'tax_icms', group: 'Impostos', label: 'ICMS ou DAS do Simples' },
    { id: 'ded_difal', type: 'EXPENSE', column: 'tax_difal', group: 'Impostos', label: 'DIFAL' },
    { id: 'ded_pis', type: 'EXPENSE', column: 'tax_pis', group: 'Impostos', label: 'PIS' },
    { id: 'ded_cofins', type: 'EXPENSE', column: 'tax_cofins', group: 'Impostos', label: 'COFINS' },
    { id: 'ded_iss', type: 'EXPENSE', column: 'tax_iss', group: 'Impostos', label: 'ISS' },
    { id: 'ded_telecom', type: 'EXPENSE', column: 'tax_fust', group: 'Impostos', label: 'FUST e FUNTTEL' },
    { id: 'irpj', type: 'EXPENSE', column: 'tax_irpj', group: 'Impostos', label: 'IRPJ' },
    { id: 'csll', type: 'EXPENSE', column: 'tax_csll', group: 'Impostos', label: 'CSLL' },
    { id: 'capital', type: 'EXPENSE', column: 'patrimonial_movements', group: 'Fora do resultado', label: 'Só mexe no caixa (parcela de empréstimo, retirada, compra de máquina)' },
]);

const byKey = new Map(LINES.map((l) => [`${l.type}|${l.id}`, l]));
const lineOf = (type, id) => byKey.get(`${type}|${id}`) ?? null;

/** Categoria sem linha (banco antigo): a saída vira despesa sem detalhamento; a entrada, outra receita. */
const FALLBACK = { REVENUE: { id: 'outras_receitas', column: 'revenue_other' }, EXPENSE: { id: 'desp_nao_detalhadas', column: 'expenses_total' } };
const lineOrFallback = (type, id) => lineOf(type, id) ?? FALLBACK[type];

/** Categorias que toda instalação ganha uma vez. Depois disso, mudar ou excluir é da pessoa. */
const DEFAULT_CATEGORIES = Object.freeze([
    ['REVENUE', 'rec_mercadorias', 'Venda de mercadorias'],
    ['REVENUE', 'rec_produtos', 'Venda de produção própria'],
    ['REVENUE', 'rec_servicos', 'Prestação de serviços'],
    ['REVENUE', 'rec_alugueis', 'Aluguéis recebidos'],
    ['REVENUE', 'rec_financeiras', 'Juros e rendimentos'],
    ['REVENUE', 'outras_receitas', 'Outras receitas'],
    ['REVENUE', 'capital', 'Empréstimo recebido'],
    ['REVENUE', 'capital', 'Dinheiro dos sócios'],

    ['EXPENSE', 'custo_vendas', 'Mercadoria e matéria-prima'],
    ['EXPENSE', 'custo_vendas', 'Frete de compra'],
    ['EXPENSE', 'desp_pessoal', 'Folha de pagamento'],
    ['EXPENSE', 'desp_pessoal', 'Pró-labore'],
    ['EXPENSE', 'desp_pessoal', 'FGTS e INSS'],
    ['EXPENSE', 'desp_pessoal', 'Benefícios e vales'],
    ['EXPENSE', 'desp_pessoal', 'Exames e segurança do trabalho'],
    ['EXPENSE', 'desp_administrativas', 'Aluguel'],
    ['EXPENSE', 'desp_administrativas', 'Energia elétrica'],
    ['EXPENSE', 'desp_administrativas', 'Água'],
    ['EXPENSE', 'desp_administrativas', 'Internet e telefone'],
    ['EXPENSE', 'desp_administrativas', 'Sistemas e assinaturas'],
    ['EXPENSE', 'desp_administrativas', 'Contador e advogado'],
    ['EXPENSE', 'desp_administrativas', 'Material de escritório e limpeza'],
    ['EXPENSE', 'desp_administrativas', 'Manutenção e consertos'],
    ['EXPENSE', 'desp_administrativas', 'Serviços de terceiros'],
    ['EXPENSE', 'desp_administrativas', 'Seguros'],
    ['EXPENSE', 'desp_administrativas', 'Outras despesas'],
    ['EXPENSE', 'desp_comerciais', 'Frete de entrega'],
    ['EXPENSE', 'desp_comerciais', 'Comissões'],
    ['EXPENSE', 'desp_comerciais', 'Propaganda e marketing'],
    ['EXPENSE', 'desp_comerciais', 'Viagens e combustível'],
    ['EXPENSE', 'desp_financeiras', 'Juros e multas'],
    ['EXPENSE', 'desp_financeiras', 'Tarifas de banco'],
    ['EXPENSE', 'desp_financeiras', 'Taxas de cartão'],
    ['EXPENSE', 'desp_tributarias', 'IPTU, alvarás e taxas'],
    ['EXPENSE', 'ded_icms', 'ICMS'],
    ['EXPENSE', 'ded_icms', 'DAS do Simples Nacional'],
    ['EXPENSE', 'ded_difal', 'DIFAL'],
    ['EXPENSE', 'ded_pis', 'PIS'],
    ['EXPENSE', 'ded_cofins', 'COFINS'],
    ['EXPENSE', 'ded_iss', 'ISS'],
    ['EXPENSE', 'irpj', 'IRPJ'],
    ['EXPENSE', 'csll', 'CSLL'],
    ['EXPENSE', 'capital', 'Parcela de empréstimo'],
    ['EXPENSE', 'capital', 'Retirada de lucro'],
    ['EXPENSE', 'capital', 'Compra de máquinas e equipamentos'],
]);

module.exports = { LINES, lineOf, lineOrFallback, DEFAULT_CATEGORIES };
