'use strict';

/**
 * Preços e DRE: quanto a empresa gasta por mês de verdade e quanto o preço de
 * hoje devolve. Só compara e sugere; a fórmula do preço continua em engine.js.
 */

const dre = require('../dre/engine');
const { createMonths } = require('../finance/months');
const { HttpError } = require('../../lib/http');

/** Já entram no preço como % do canal (comissão, frete, custo financeiro): somar de novo contaria duas vezes. */
const OPTIONAL = Object.freeze(['desp_comerciais', 'desp_financeiras']);
const OTHER = ['desp_administrativas', 'desp_tributarias', 'desp_nao_detalhadas'];
const TAX_FIELDS = ['icms_out_percent', 'difal_out_percent', 'pis_out_percent', 'cofins_out_percent', 'ir_csll_percent'];
const SALE_FIELDS = ['commission_percent', 'marketing_percent', 'freight_percent'];
const round = (v) => Math.round(v * 100) / 100;

/** Médias por mês do período. `entries` já sem os meses pela metade. Função pura. */
function averages(entries, details, regime) {
    const years = [...new Set(entries.map((e) => String(e.period_start).slice(0, 4)))];
    const total = {};
    for (const year of years) {
        const own = entries.filter((e) => String(e.period_start).startsWith(year));
        const ids = new Set(own.map((e) => String(e.id)));
        const report = dre.buildYear({ entries: own, details: details.filter((d) => ids.has(String(d.entry_id))), regime });
        for (const line of report.lines) total[line.id] = (total[line.id] ?? 0) + Number(line.total || 0);
    }
    const n = entries.length;
    const of = (id) => round(Math.abs(total[id] ?? 0) / n);
    const months = entries.map((e) => String(e.period_start).slice(0, 7)).sort();
    const outras = round(OTHER.reduce((a, id) => a + of(id), 0));
    const taxes = Math.abs(total.deducoes ?? 0) + Math.abs(total.irpj ?? 0) + Math.abs(total.csll ?? 0);
    return {
        de: months[0], ate: months.at(-1), meses: n,
        pessoal: of('desp_pessoal'), outras, sem_detalhe: of('desp_nao_detalhadas'), comerciais: of('desp_comerciais'), financeiras: of('desp_financeiras'),
        vendas: of('receita_bruta'), impostos_percentual: total.receita_bruta ? round(taxes / Math.abs(total.receita_bruta) * 100) : null,
    };
}

/** O que o preço recupera: cada venda leva a parte das despesas do canal dividida pela meta dele. */
function recovery(channels, totals) {
    const share = (ch, key) => Number(ch[key] || 0) / 100;
    const list = channels.map((ch) => ({
        meta: Number(ch.sales_target || 0),
        despesas: totals.fixed * share(ch, 'fixed_cost_share_percent') + totals.prolabore * share(ch, 'prolabore_share_percent') + totals.payroll * share(ch, 'payroll_share_percent'),
        impostos: TAX_FIELDS.reduce((a, f) => a + Number(ch[f] || 0), 0),
        venda: SALE_FIELDS.reduce((a, f) => a + Number(ch[f] || 0), 0),
        financeiro: Number(ch.financial_cost_percent || 0),
    })).filter((c) => c.meta > 0);
    const meta = round(list.reduce((a, c) => a + c.meta, 0));
    return {
        meta, na_meta: round(list.reduce((a, c) => a + c.despesas, 0)),
        impostos_percentual: meta > 0 ? round(list.reduce((a, c) => a + c.impostos * c.meta, 0) / meta) : null,
        cobra_venda: list.some((c) => c.venda > 0), cobra_financeiro: list.some((c) => c.financeiro > 0),
    };
}

function createStructure(pool, service) {
    const months = createMonths(pool);

    /** Sem período escolhido: os últimos 12 meses com DRE. Mês pela metade puxaria a média para baixo. */
    const suggestion = async (company, range) => {
        const all = (await months.entries([company.id])).sort((a, b) => String(a.period_start).localeCompare(String(b.period_start)));
        const full = all.filter((e) => !e.parcial);
        const chosen = range ? full.filter((e) => { const m = String(e.period_start).slice(0, 7); return m >= range.from && m <= range.to; }) : full.slice(-12);
        if (chosen.length === 0) return { sugestao: null, disponiveis: full.map((e) => String(e.period_start).slice(0, 7)) };
        return {
            sugestao: averages(chosen, await months.details(chosen), company.tax_regime || 'LUCRO_REAL'),
            disponiveis: full.map((e) => String(e.period_start).slice(0, 7)),
        };
    };

    const compare = async (company, range = null) => {
        const [registered, dreInUse, channels, { sugestao, disponiveis }] = await Promise.all([
            service.getRegistered(company.id), service.getFromDre(company.id), service.listChannels(company.id), suggestion(company, range),
        ]);
        const totals = dreInUse ? { fixed: dreInUse.outras, prolabore: 0, payroll: dreInUse.pessoal } : registered;
        const usado = round(totals.fixed + totals.prolabore + totals.payroll);
        const preco = recovery(channels, totals);
        const avisos = [];
        if (sugestao) {
            if (sugestao.sem_detalhe > (sugestao.pessoal + sugestao.outras) * 0.2) avisos.push('Boa parte das despesas da DRE está sem detalhe. Pode haver comissão ou folha no meio.');
            if (sugestao.meses < 3) avisos.push(`A média usa só ${sugestao.meses} ${sugestao.meses === 1 ? 'mês' : 'meses'}. Com mais meses ela fica mais confiável.`);
        }
        return {
            fonte: dreInUse ? 'dre' : 'cadastro',
            cadastro: { outras: round(registered.fixed), prolabore: round(registered.prolabore), folha: round(registered.payroll), pessoal: round(registered.payroll + registered.prolabore), total: round(registered.fixed + registered.prolabore + registered.payroll) },
            dre: dreInUse, sugestao, disponiveis, usado,
            preco: {
                ...preco,
                // Vendendo menos que a meta, o preço devolve menos que as despesas do mês.
                no_ritmo: sugestao && preco.meta > 0 ? round(preco.na_meta / preco.meta * sugestao.vendas) : null,
            },
            avisos,
        };
    };

    const choose = async (company, range, include) => {
        if (range.from > range.to) throw new HttpError(400, 'O mês inicial vem depois do final.');
        const { sugestao: s } = await suggestion(company, range);
        if (!s) throw new HttpError(400, 'Não há DRE completa neste período.');
        const incluir = OPTIONAL.filter((id) => Array.isArray(include) && include.includes(id));
        const extra = (incluir.includes('desp_comerciais') ? s.comerciais : 0) + (incluir.includes('desp_financeiras') ? s.financeiras : 0);
        const v = { outras: round(s.outras + extra), pessoal: s.pessoal, de: s.de, ate: s.ate, meses: s.meses, incluir };
        if (v.outras + v.pessoal <= 0) throw new HttpError(400, 'A DRE deste período não tem despesas.');
        return v;
    };

    return { compare, choose };
}

module.exports = { createStructure, averages, recovery };
