'use strict';

/** Lançamentos mensais: ler, gravar, copiar e excluir. A importação (balancete e DRE) fica em routes/imports.js. */

const express = require('express');
const { HttpError, route, num, text, monthKey } = require('../lib/http');
const { entryTotals } = require('../services/finance/totals');
const { createBooks, fullColumns, monthLabel, isConfirmed, filledError, VALUE_COLUMNS } = require('../services/finance/books');
const { todayKey } = require('../lib/dates');
const { monthStatus } = require('../services/finance/overview');
const { fixMojibake } = require('../services/dre/engine');

module.exports = function createEntriesRouter({ pool, access, logAction }) {
    const router = express.Router();
    const books = createBooks(pool);
    const { months, inTransaction, findEntry, saveEntry, replaceDetails, fromBills } = books;

    // ------------------------------------------------------------------ leitura

    /** Os 12 meses do ano: situação, totais e quantas contas detalhadas cada um tem. */
    router.get('/months', route(async (req, res) => {
        const company = await access.assertCompany(req.user, req.query.companyId);
        const year = Number(req.query.year) || new Date().getFullYear();
        const all = await months.entries([company.id]);
        const rows = all.filter((e) => String(e.period_start).slice(0, 4) === String(year));
        const typedIds = rows.filter((e) => e.origem === 'totais').map((e) => e.id);
        const [counts] = typedIds.length > 0 ? await pool.query('SELECT entry_id, COUNT(*) AS contas FROM entry_details WHERE entry_id IN (?) GROUP BY entry_id', [typedIds]) : [[]];
        const contas = new Map(counts.map((c) => [String(c.entry_id), Number(c.contas)]));
        const byKey = new Map(rows.map((r) => [String(r.period_start).slice(0, 7), r]));
        const { primeiro, anos } = months.span(all);
        const meses = monthStatus({ year, launched: new Set(byKey.keys()), firstMonth: primeiro, today: todayKey() })
            .map((m) => {
                const e = byKey.get(m.mes);
                if (!e) return m;
                const common = { ...m, origem: e.origem, parcial: e.parcial, ...entryTotals(e) };
                return e.origem === 'contas'
                    ? { ...common, entry_id: null, contas: e.qtd_contas, observacao: '' }
                    : { ...common, entry_id: e.id, contas: contas.get(String(e.id)) ?? 0, observacao: e.notes || '' };
            });
        res.json({ ano: year, anos, meses });
    }));

    router.get('/entries', route(async (req, res) => {
        const company = await access.assertCompany(req.user, req.query.companyId);
        const entry = await findEntry(company.id, monthKey(req.query.month));
        if (!entry) { res.json(null); return; }
        const [details] = await pool.execute(
            `SELECT ed.*, c.name AS category_name FROM entry_details ed LEFT JOIN categories c ON c.id = ed.category_id WHERE ed.entry_id = ? ORDER BY ed.id`,
            [entry.id],
        );
        // Importações antigas gravaram acento quebrado; a tela mostra certo e, ao salvar o mês, corrige.
        res.json({ ...entry, details: details.map((d) => ({ ...d, description: fixMojibake(d.description) })) });
    }));

    // ------------------------------------------------------------------ gravação

    /**
     * Corpo: { companyId, month, values: { coluna: valor }, notes, details?, confirm? }. Sem `details`, o detalhamento
     * fica como está. `confirm` é preciso quando o mês é a soma das contas: digitar o total troca a origem dele.
     */
    router.put('/entries', route(async (req, res) => {
        const company = await access.assertBooks(req.user, req.body.companyId);
        const month = monthKey(req.body.month);
        const values = req.body.values;
        if (!values || typeof values !== 'object') throw new HttpError(400, 'Faltam os valores do mês.');
        const columns = Object.fromEntries(VALUE_COLUMNS.filter((c) => values[c] !== undefined).map((c) => [c, num(values[c])]));
        if (!isConfirmed(req.body.confirm) && (await fromBills(company.id, [month])).length > 0) throw filledError(`${monthLabel(month)} é a soma das contas do Caixa. Confirme para usar os totais digitados no lugar.`);
        const id = await inTransaction(async (conn) => {
            const isNew = !await findEntry(company.id, month, conn);
            const entryId = await saveEntry(conn, company.id, month, isNew ? fullColumns(columns) : columns, text(req.body.notes, 5000));
            if (Array.isArray(req.body.details)) await replaceDetails(conn, company.id, entryId, req.body.details);
            return entryId;
        });
        await logAction(req.user, 'MES_SALVO', `Lançamento de ${monthLabel(month)} salvo em ${company.name}.`, { companyId: company.id });
        res.json({ success: true, id });
    }));

    router.post('/entries/clone', route(async (req, res) => {
        const company = await access.assertBooks(req.user, req.body.companyId);
        const from = monthKey(req.body.sourceMonth, 'mês de origem');
        const to = monthKey(req.body.targetMonth, 'mês de destino');
        const source = await findEntry(company.id, from);
        if (!source) throw new HttpError(404, `${monthLabel(from)} não tem lançamento para copiar.`);
        if (await findEntry(company.id, to)) throw new HttpError(409, `${monthLabel(to)} já tem valores. Exclua o mês antes de copiar por cima.`);
        if ((await fromBills(company.id, [to])).length > 0) throw new HttpError(409, `${monthLabel(to)} é a soma das contas do Caixa. Para usar totais no lugar, abra o mês e escolha digitar os totais.`);
        await inTransaction(async (conn) => {
            const [details] = await conn.execute('SELECT * FROM entry_details WHERE entry_id = ?', [source.id]);
            const entryId = await saveEntry(conn, company.id, to, fullColumns(source), `Copiado de ${monthLabel(from)}`);
            await replaceDetails(conn, company.id, entryId, details);
        });
        await logAction(req.user, 'MES_COPIADO', `${monthLabel(from)} copiado para ${monthLabel(to)} em ${company.name}.`, { companyId: company.id });
        res.json({ success: true });
    }));

    router.delete('/entries', route(async (req, res) => {
        const company = await access.assertBooks(req.user, req.query.companyId);
        const month = monthKey(req.query.month);
        const entry = await findEntry(company.id, month);
        if (!entry) throw new HttpError(404, `${monthLabel(month)} não tem lançamento.`);
        await inTransaction(async (conn) => {
            await conn.execute('DELETE FROM entry_details WHERE entry_id = ?', [entry.id]);
            await conn.execute('DELETE FROM monthly_entries WHERE id = ?', [entry.id]);
        });
        await logAction(req.user, 'MES_EXCLUIDO', `Lançamento de ${monthLabel(month)} excluído em ${company.name}.`, { companyId: company.id });
        // Sem os totais, o mês volta a ser a soma das contas, se houver.
        res.json({ success: true, origem: (await fromBills(company.id, [month])).length > 0 ? 'contas' : null });
    }));

    return router;
};
