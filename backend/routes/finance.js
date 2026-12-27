'use strict';

/**
 * Visões do negócio: Início (caminho do dinheiro, meses, pendências), análise
 * do período, saúde, projeções e metas. Aceitam uma empresa ou um grupo e
 * tiram todos os números de services/finance/totals.js.
 */

const express = require('express');
const { HttpError, route, num, monthKey } = require('../lib/http');
const { TAXES, byMonth, sumTotals } = require('../services/finance/totals');
const { buildOverview } = require('../services/finance/overview');
const { buildHealth } = require('../services/finance/health');
const { groupAccounts, rankPartners, expenseCoverage } = require('../services/finance/details');
const { createMonths } = require('../services/finance/months');
const { extrasOf } = require('../services/security/access');
const { createPricingService } = require('../services/PricingService');
const { todayKey } = require('../lib/dates');

const yearOf = (v) => {
    const y = v === undefined || v === '' ? new Date().getFullYear() : Number(v);
    if (!Number.isInteger(y) || y < 2000 || y > 2100) throw new HttpError(400, 'Ano inválido.');
    return y;
};

module.exports = function createFinanceRouter({ pool, access, logAction }) {
    const router = express.Router();
    const pricing = createPricingService(pool);
    const months = createMonths(pool);
    const between = (rows, from, to) => rows.filter((e) => String(e.period_start).slice(0, 7) >= from && String(e.period_start).slice(0, 7) <= to);

    const goalOf = async (ids, year) => {
        const [[row]] = await pool.query('SELECT SUM(planned_amount) AS total FROM budget_goals WHERE company_id IN (?) AND year = ?', [ids, year]);
        return num(row.total) || null;
    };

    router.get('/overview', route(async (req, res) => {
        const scope = await access.assertScope(req.user, req.query);
        const year = yearOf(req.query.year);
        const today = todayKey();
        const [all, goal] = await Promise.all([months.entries(scope.ids), goalOf(scope.ids, year)]);
        const entries = between(all, `${year}-01`, `${year}-12`);
        const previousEntries = between(all, `${year - 1}-01`, `${year - 1}-12`);
        const { primeiro, anos } = months.span(all);

        let extra = {};
        if (!scope.group) {
            const companyId = scope.ids[0];
            const [coverage, painel, [dismissed]] = await Promise.all([
                months.details(entries).then((details) => expenseCoverage(entries, details)),
                extrasOf(scope.companies[0]).precos ? pricing.getPainel(companyId) : null,
                pool.execute('SELECT notice_id FROM dismissed_notices WHERE company_id = ?', [companyId]),
            ]);
            extra = { coverage, painel, dismissed: new Set(dismissed.map((d) => d.notice_id)) };
        }

        const overview = buildOverview({
            year, today, entries, previousEntries, goal,
            firstMonth: primeiro,
            ...extra,
        });

        // Grupo: mostra o que falta em cada empresa, já que os lançamentos são por empresa.
        if (scope.group) {
            overview.empresas = scope.companies.map((c) => {
                const own = entries.filter((e) => String(e.company_id) === String(c.id));
                return { id: c.id, nome: c.trade_name || c.name, meses_lancados: byMonth(own).length, total: sumTotals(byMonth(own)) };
            });
            overview.pendencias = [];
        }
        res.json({ ...overview, anos, tributos: TAXES.map(({ id, label }) => ({ id, label })) });
    }));

    router.post('/overview/dismiss', route(async (req, res) => {
        const company = await access.assertCompany(req.user, req.body.companyId);
        const id = String(req.body.id ?? '');
        if (!/^[a-z-]+:[\w:.-]+$/.test(id) || id.length > 80) throw new HttpError(400, 'Aviso inválido.');
        await pool.execute('INSERT IGNORE INTO dismissed_notices (company_id, notice_id, user_id) VALUES (?, ?, ?)', [company.id, id, req.user.id]);
        await logAction(req.user, 'AVISO_CONFERIDO', `Aviso "${id}" marcado como conferido em ${company.name}.`, { companyId: company.id });
        res.json({ success: true });
    }));

    router.delete('/overview/dismiss', route(async (req, res) => {
        const company = await access.assertCompany(req.user, req.query.companyId);
        await pool.execute('DELETE FROM dismissed_notices WHERE company_id = ? AND notice_id = ?', [company.id, String(req.query.id ?? '')]);
        res.json({ success: true });
    }));

    /** Período livre: mês a mês, impostos, contas principais e ranking. */
    router.get('/analysis', route(async (req, res) => {
        const scope = await access.assertScope(req.user, req.query);
        const from = monthKey(req.query.from, 'mês inicial');
        const to = monthKey(req.query.to, 'mês final');
        if (from > to) throw new HttpError(400, 'O mês inicial vem depois do final.');
        const back = (key) => `${Number(key.slice(0, 4)) - 1}${key.slice(4)}`;
        const [entries, previousEntries] = await Promise.all([
            months.entries(scope.ids, from, to),
            months.entries(scope.ids, back(from), back(to)),
        ]);
        const list = byMonth(entries);
        const launched = new Set(list.map((m) => m.mes));
        const previous = byMonth(previousEntries).filter((m) => launched.has(`${Number(m.mes.slice(0, 4)) + 1}${m.mes.slice(4)}`));
        const details = await months.details(entries);
        res.json({
            de: from, ate: to,
            empresas: scope.companies.map((c) => ({ id: c.id, nome: c.trade_name || c.name })),
            meses: list,
            total: sumTotals(list),
            anterior: previous.length > 0 ? { meses: previous.length, total: sumTotals(previous) } : null,
            tributos: TAXES.map(({ id, label }) => ({ id, label })),
            contas: groupAccounts(details),
            ranking: { clientes: rankPartners(details, 'REVENUE'), fornecedores: rankPartners(details, 'EXPENSE') },
        });
    }));

    router.get('/health', route(async (req, res) => {
        const scope = await access.assertScope(req.user, req.query);
        const year = yearOf(req.query.year);
        const list = byMonth(await months.entries(scope.ids, `${year}-01`, `${year}-12`));
        const total = sumTotals(list);
        res.json({ ...buildHealth({ year, today: todayKey(), months: list, total, goal: await goalOf(scope.ids, year) }), meses: list, total });
    }));

    /** Todo o histórico lançado: a tela projeta os próximos 12 meses. */
    router.get('/projections', route(async (req, res) => {
        const scope = await access.assertScope(req.user, req.query);
        // O mês pela metade puxaria a média e a tendência para baixo.
        res.json({ meses: byMonth(await months.entries(scope.ids)).filter((m) => !m.parcial && (m.faturamento > 0 || m.despesas > 0)) });
    }));

    router.put('/goals', route(async (req, res) => {
        const company = await access.assertCompany(req.user, req.body.companyId);
        const year = yearOf(req.body.year);
        const amount = num(req.body.amount);
        if (amount <= 0) throw new HttpError(400, 'Informe um valor de meta maior que zero.');
        await pool.execute('DELETE FROM budget_goals WHERE company_id = ? AND year = ?', [company.id, year]);
        await pool.execute('INSERT INTO budget_goals (company_id, year, planned_amount) VALUES (?, ?, ?)', [company.id, year, amount]);
        await logAction(req.user, 'META_DEFINIDA', `Meta de ${year} de ${company.name}: ${amount.toFixed(2)}.`, { companyId: company.id });
        res.json({ success: true });
    }));

    router.delete('/goals', route(async (req, res) => {
        const company = await access.assertCompany(req.user, req.query.companyId);
        const year = yearOf(req.query.year);
        await pool.execute('DELETE FROM budget_goals WHERE company_id = ? AND year = ?', [company.id, year]);
        await logAction(req.user, 'META_REMOVIDA', `Meta de ${year} de ${company.name} removida.`, { companyId: company.id });
        res.json({ success: true });
    }));

    return router;
};
