'use strict';

/**
 * Relatórios contábeis: DRE completa (estrutura da Lei 6.404/76 e CPC 26).
 */

const express = require('express');
const dre = require('../services/dre/engine');
const { createMonths } = require('../services/finance/months');
const { route } = require('../lib/http');

module.exports = function createReportsRouter({ pool, access }) {
    const router = express.Router();

    const months = createMonths(pool);

    const loadYear = async (companyId, year, regime) => {
        const entries = await months.entries([companyId], `${year}-01`, `${year}-12`);
        const report = dre.buildYear({ entries, details: await months.details(entries), regime });
        const byKey = new Map(entries.map((e) => [Number(String(e.period_start).slice(5, 7)), e]));
        return { ...report, months: report.months.map((m) => ({ ...m, origem: byKey.get(m.month)?.origem ?? null, parcial: Boolean(byKey.get(m.month)?.parcial) })) };
    };

    /**
     * GET /api/reports/dre/completa?companyId=14&year=2026
     * Ano pedido + ano anterior (para a análise horizontal) + meta de faturamento.
     */
    router.get('/reports/dre/completa', route(async (req, res) => {
        const year = Number(req.query.year) || new Date().getFullYear();
        const company = await access.assertCompany(req.user, req.query.companyId);
        const regime = company.tax_regime || 'LUCRO_REAL';
        const [atual, anterior, goals] = await Promise.all([
            loadYear(company.id, year, regime),
            loadYear(company.id, year - 1, regime),
            pool.execute('SELECT planned_amount FROM budget_goals WHERE company_id = ? AND year = ?', [company.id, year]).then(([r]) => r),
        ]);
        res.json({
            empresa: { id: company.id, nome: company.trade_name || company.name, razao_social: company.name, cnpj: company.tax_id, regime },
            ano: year,
            atual,
            anterior: { ano: year - 1, tem_dados: anterior.conferencia.meses_lancados > 0, lines: anterior.lines.map(({ id, values, total }) => ({ id, values, total })) },
            meta_faturamento: goals[0] ? Number(goals[0].planned_amount) : null,
        });
    }));

    return router;
};
