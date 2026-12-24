'use strict';

/**
 * A ÚNICA definição dos totais de um mês. Início, Resultado, saúde, projeções
 * e exportações usam estas contas, para o mesmo número aparecer igual em
 * qualquer tela.
 *
 *   faturamento      = produção própria + revenda + serviços + aluguéis
 *   impostos         = todos os tributos lançados (faturamento e lucro)
 *   operacao (sobra) = faturamento − impostos − compras − despesas
 *   lucro_liquido    = operacao + outras receitas          (= DRE)
 *   receita_liquida  = faturamento − impostos sobre o faturamento (= DRE)
 *   margem_liquida   = lucro_liquido ÷ receita_liquida     (= DRE)
 *
 * "Outras receitas" (financeiras, venda de bens…) nunca entram no faturamento.
 * Saídas de capital (empréstimos, dividendos) saem do caixa, não do resultado.
 */

const { num } = require('../../lib/http');

const REVENUES = Object.freeze(['revenue_product', 'revenue_resale', 'revenue_service', 'revenue_rent']);

const TAXES = Object.freeze([
    { id: 'icms', label: 'ICMS / DAS', fields: ['tax_icms'] },
    { id: 'difal', label: 'DIFAL', fields: ['tax_difal'] },
    { id: 'pis', label: 'PIS', fields: ['tax_pis'] },
    { id: 'cofins', label: 'COFINS', fields: ['tax_cofins'] },
    { id: 'iss', label: 'ISS', fields: ['tax_iss'] },
    { id: 'telecom', label: 'FUST / FUNTTEL', fields: ['tax_fust', 'tax_funtell'] },
    { id: 'irpj', label: 'IRPJ', fields: ['tax_irpj', 'tax_additional_irpj'], sobre_lucro: true },
    { id: 'csll', label: 'CSLL', fields: ['tax_csll'], sobre_lucro: true },
]);

const sumFields = (entry, fields) => fields.reduce((acc, f) => acc + num(entry[f]), 0);
const ratio = (a, b) => (b > 0 ? (a / b) * 100 : null);

const BASE = Object.freeze(['faturamento', 'outras_receitas', 'impostos', 'compras', 'despesas', 'saidas_capital']);

/** Derivados a partir dos valores básicos (servem ao mês e à soma dos meses). */
function finish(base, tributos) {
    const impostosLucro = TAXES.filter((t) => t.sobre_lucro).reduce((acc, t) => acc + tributos[t.id], 0);
    const operacao = base.faturamento - base.impostos - base.compras - base.despesas;
    const receitaLiquida = base.faturamento - (base.impostos - impostosLucro);
    const lucro = operacao + base.outras_receitas;
    return {
        ...base,
        tributos,
        receita_liquida: receitaLiquida,
        operacao,
        lucro_liquido: lucro,
        margem_operacao: ratio(operacao, base.faturamento),
        margem_liquida: ratio(lucro, receitaLiquida),
        carga_tributaria: ratio(base.impostos, base.faturamento),
    };
}

/** Totais de um lançamento mensal (linha de monthly_entries). */
function entryTotals(entry = {}) {
    const tributos = Object.fromEntries(TAXES.map((t) => [t.id, sumFields(entry, t.fields)]));
    return finish({
        faturamento: sumFields(entry, REVENUES),
        outras_receitas: num(entry.revenue_other),
        impostos: Object.values(tributos).reduce((a, b) => a + b, 0),
        compras: num(entry.purchases_total),
        despesas: num(entry.expenses_total),
        saidas_capital: num(entry.patrimonial_movements),
    }, tributos);
}

/** Soma de vários totais (meses de uma empresa, ou empresas de um grupo). */
function sumTotals(list) {
    const base = Object.fromEntries(BASE.map((k) => [k, list.reduce((acc, t) => acc + t[k], 0)]));
    const tributos = Object.fromEntries(TAXES.map((x) => [x.id, list.reduce((acc, t) => acc + t.tributos[x.id], 0)]));
    return finish(base, tributos);
}

/**
 * Lançamentos → um total por mês, em ordem: [{ mes: '2026-01', ...totais }].
 * `parcial`: o mês corrente, somado das contas do Caixa, que ainda vai mudar.
 */
function byMonth(entries) {
    const groups = new Map();
    for (const e of entries) {
        const key = String(e.period_start).slice(0, 7);
        if (!groups.has(key)) groups.set(key, []);
        groups.get(key).push(e);
    }
    return [...groups.entries()].sort(([a], [b]) => (a < b ? -1 : 1))
        .map(([mes, list]) => ({ mes, parcial: list.some((e) => Boolean(e.parcial)), ...sumTotals(list.map(entryTotals)) }));
}

module.exports = { REVENUES, TAXES, entryTotals, sumTotals, byMonth, ratio };
