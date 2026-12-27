'use strict';

/** Contas a pagar e a receber: criar, repetir, parcelar, pagar, desfazer e trazer dos custos. */

const express = require('express');
const { HttpError, route, num, text, idOrNull, monthKey } = require('../lib/http');
const { todayKey, addMonths, monthsBetween, dayInMonth, dayKey, brDay } = require('../lib/dates');
const { toCents, fromCents, planInstallments, nextMonthFor } = require('../services/finance/bills');
const { HORIZON, assertBank, assertPartner, generateMonthly, topUp, inTransaction } = require('../services/finance/ledger');
const { createMonths, BILLS_SQL } = require('../services/finance/months');
const { groupAccounts } = require('../services/finance/details');
const { suggestionsFrom } = require('../services/finance/costs');

const TYPES = new Set(['REVENUE', 'EXPENSE']);
const MAX_INSTALLMENTS = 120;
const brl = (v) => num(v).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' }).replace(/\u00a0/g, ' ');

const LIST_SQL = `
    SELECT b.id, b.type, b.description, b.category_id, c.name AS category, b.partner_id, p.name AS partner, b.bank_account_id, a.name AS bank,
           b.due_date, b.competence, b.amount, b.paid_date, b.paid_amount, b.series_id, s.kind AS repeats, b.installment, b.installments, b.notes
    FROM bills b
    LEFT JOIN categories c ON c.id = b.category_id
    LEFT JOIN partners p ON p.id = b.partner_id AND p.company_id = b.company_id
    LEFT JOIN bank_accounts a ON a.id = b.bank_account_id AND a.company_id = b.company_id
    LEFT JOIN bill_series s ON s.id = b.series_id`;
const present = (b) => ({ ...b, competence: String(b.competence).slice(0, 7), amount: num(b.amount), paid_amount: b.paid_amount === null ? null : num(b.paid_amount) });

module.exports = function createBillsRouter({ pool, access, logAction }) {
    const router = express.Router();
    const months = createMonths(pool);

    // ------------------------------------------------------------------ conferência do que vem da tela

    const amountOf = (v) => {
        const cents = toCents(v);
        if (cents <= 0) throw new HttpError(400, 'Informe um valor maior que zero.');
        if (cents > 1e13) throw new HttpError(400, 'Este valor é grande demais.');
        return fromCents(cents);
    };

    const categoryOf = async (conn, id, type) => {
        const [rows] = await conn.query('SELECT * FROM categories WHERE id = ?', [idOrNull(id)]);
        const c = rows[0];
        // Sem categoria com lugar no resultado, a conta sumiria da DRE sem ninguém notar.
        if (!c || !c.dre_line) throw new HttpError(400, 'Escolha a categoria: é ela que diz onde a conta entra no resultado.');
        if (c.type !== type) throw new HttpError(400, `"${c.name}" é uma categoria de ${c.type === 'REVENUE' ? 'entrada' : 'saída'}.`);
        return c.id;
    };

    /** Cliente ou fornecedor pelo número; ou pelo nome, criando o cadastro se for novo. */
    const partnerOf = async (conn, companyId, body, type) => {
        const name = text(body.partner_name, 150);
        if (!name) return body.partner_id ? assertPartner(conn, companyId, body.partner_id) : null;
        const [found] = await conn.query('SELECT id FROM partners WHERE company_id = ? AND name = ? ORDER BY id LIMIT 1', [companyId, name]);
        if (found.length > 0) return found[0].id;
        const [r] = await conn.query('INSERT INTO partners (company_id, name, type) VALUES (?, ?, ?)', [companyId, name, type === 'REVENUE' ? 'CLIENT' : 'SUPPLIER']);
        return r.insertId;
    };

    const optionalBank = async (conn, companyId, id) => (id ? (await assertBank(conn, companyId, id)).id : null);

    // ------------------------------------------------------------------ leitura

    /** Contas em aberto até `until` (sem ele, todas) e as que foram pagas hoje, para dar tempo de desfazer. */
    router.get('/bills', route(async (req, res) => {
        const company = await access.assertCompany(req.user, req.query.companyId);
        await topUp(pool, [company.id]);
        const today = todayKey();
        const until = req.query.until ? dayKey(req.query.until) : '9999-12-31';
        const [[rows], [[later]]] = await Promise.all([
            pool.query(`${LIST_SQL} WHERE b.company_id = ? AND ((b.paid_date IS NULL AND b.due_date <= ?) OR b.paid_date = ?) ORDER BY b.due_date, b.id`, [company.id, until, today]),
            pool.query('SELECT COUNT(*) AS total FROM bills WHERE company_id = ? AND paid_date IS NULL AND due_date > ?', [company.id, until]),
        ]);
        res.json({ hoje: today, resultado_desde: company.bills_from ? String(company.bills_from).slice(0, 7) : null, contas: rows.map(present), depois: Number(later.total) });
    }));

    /** As contas de um mês do resultado, e se é delas que ele sai. */
    router.get('/bills/month', route(async (req, res) => {
        const company = await access.assertCompany(req.user, req.query.companyId);
        const month = monthKey(req.query.month);
        const [entry] = await months.entries([company.id], month, month);
        const [bills] = await pool.query(`${BILLS_SQL} WHERE b.company_id = ? AND b.competence = ? ORDER BY b.due_date, b.id`, [company.id, `${month}-01`]);
        const total = (type) => fromCents(bills.filter((b) => b.type === type).reduce((a, b) => a + toCents(b.amount), 0));
        const from = company.bills_from ? String(company.bills_from).slice(0, 7) : null;
        res.json({
            qtd: bills.length,
            entradas: total('REVENUE'),
            saidas: total('EXPENSE'),
            soma: entry?.origem === 'contas' ? 'sim' : entry ? 'digitado' : bills.length === 0 ? 'vazio' : month > todayKey().slice(0, 7) ? 'futuro' : from && month < from ? 'antes' : 'sim',
            desde: from,
            parcial: Boolean(entry?.parcial),
            valores: entry?.origem === 'contas' ? Object.fromEntries(Object.entries(entry).filter(([k]) => /^(revenue_|tax_|purchases_total|expenses_total|patrimonial_movements)/.test(k))) : null,
            contas: entry?.origem === 'contas' ? groupAccounts(entry.detalhes) : [],
        });
    }));

    /** Desde que mês as contas formam o resultado. Meses digitados continuam como estão. */
    router.put('/bills/from', route(async (req, res) => {
        const company = await access.assertCompany(req.user, req.body.companyId);
        const month = monthKey(req.body.month);
        if (month > todayKey().slice(0, 7)) throw new HttpError(400, 'Este mês ainda não chegou.');
        await pool.query('UPDATE companies SET bills_from = ? WHERE id = ?', [`${month}-01`, company.id]);
        await logAction(req.user, 'CONTAS_DESDE', `As contas do Caixa formam o resultado de ${company.name} desde ${month.split('-').reverse().join('/')}.`, { companyId: company.id });
        res.json({ success: true });
    }));

    // ------------------------------------------------------------------ gravação

    const insertSeries = (conn, companyId, s) => conn.query(
        `INSERT INTO bill_series (company_id, kind, type, description, category_id, partner_id, bank_account_id, amount, due_day, competence_offset, first_month, last_month, origin)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [companyId, s.kind, s.type, s.description, s.category_id, s.partner_id ?? null, s.bank_account_id ?? null, s.amount, s.due_day, s.competence_offset ?? 0, `${s.first_month}-01`, s.last_month ? `${s.last_month}-01` : null, s.origin ?? null],
    ).then(([r]) => r.insertId);

    const createMonthly = async (conn, companyId, values) => {
        const series = { ...values, kind: 'MONTHLY', company_id: companyId };
        series.id = await insertSeries(conn, companyId, series);
        // Conta que começou no passado também nasce com o ano à frente completo.
        return generateMonthly(conn, series, addMonths(todayKey().slice(0, 7), HORIZON));
    };

    /** O resultado passa a somar as contas a partir do mês em que a empresa começa a usar o Caixa. */
    const startUsing = (conn, companyId) => conn.query('UPDATE companies SET bills_from = ? WHERE id = ? AND bills_from IS NULL', [`${todayKey().slice(0, 7)}-01`, companyId]);

    /**
     * Corpo: { companyId, type, description, category_id, partner_id | partner_name, bank_account_id, due_date, competence, amount, notes,
     *          repeat: { kind: 'once' | 'installments' | 'monthly', count } }
     * Em parcelas, `amount` é o total e todas pertencem ao mesmo mês (o da compra ou da venda).
     */
    router.post('/bills', route(async (req, res) => {
        const company = await access.assertCompany(req.user, req.body.companyId);
        const { body } = req;
        if (!TYPES.has(body.type)) throw new HttpError(400, 'Escolha se é a pagar ou a receber.');
        const description = text(body.description, 160);
        if (!description) throw new HttpError(400, 'Escreva a descrição da conta.');
        const due = dayKey(body.due_date, 'o vencimento');
        const amount = amountOf(body.amount);
        const competence = body.competence ? monthKey(body.competence, 'mês a que a conta pertence') : due.slice(0, 7);
        const kind = body.repeat?.kind ?? 'once';
        const count = Number(body.repeat?.count) || 0;
        if (!['once', 'installments', 'monthly'].includes(kind)) throw new HttpError(400, 'Repetição inválida.');
        if (kind === 'installments' && (!Number.isInteger(count) || count < 2 || count > MAX_INSTALLMENTS)) throw new HttpError(400, `Informe de 2 a ${MAX_INSTALLMENTS} parcelas.`);
        if (kind === 'installments' && toCents(amount) < count) throw new HttpError(400, 'O valor é pequeno demais para tantas parcelas.');
        if (kind === 'monthly' && monthsBetween(due.slice(0, 7), todayKey().slice(0, 7)) > 24) throw new HttpError(400, 'Comece a conta mensal, no máximo, 2 anos atrás.');

        const created = await inTransaction(pool, async (conn) => {
            const base = {
                type: body.type, description, amount,
                category_id: await categoryOf(conn, body.category_id, body.type),
                partner_id: await partnerOf(conn, company.id, body, body.type),
                bank_account_id: await optionalBank(conn, company.id, body.bank_account_id),
            };
            await startUsing(conn, company.id);
            if (kind === 'monthly') {
                const first = due.slice(0, 7);
                return createMonthly(conn, company.id, { ...base, due_day: Number(due.slice(8)), first_month: first, last_month: count > 0 ? addMonths(first, count - 1) : null, competence_offset: monthsBetween(first, competence) });
            }
            const plan = kind === 'installments' ? planInstallments({ total: amount, count, firstDue: due }) : [{ installment: null, due_date: due, amount }];
            const seriesId = kind === 'installments'
                ? await insertSeries(conn, company.id, { ...base, kind: 'INSTALLMENTS', due_day: Number(due.slice(8)), first_month: due.slice(0, 7), last_month: plan[plan.length - 1].due_date.slice(0, 7) })
                : null;
            await conn.query(
                'INSERT INTO bills (company_id, type, description, category_id, partner_id, bank_account_id, due_date, competence, amount, series_id, installment, installments, notes, created_by) VALUES ?',
                [plan.map((p) => [company.id, base.type, base.description, base.category_id, base.partner_id, base.bank_account_id, p.due_date, `${competence}-01`, p.amount, seriesId, p.installment, seriesId ? count : null, text(body.notes, 500) || null, req.user.id])],
            );
            return plan.length;
        });
        await logAction(req.user, 'CONTA_CRIADA', `${description}: ${brl(amount)} a ${body.type === 'REVENUE' ? 'receber' : 'pagar'} em ${company.name}${kind === 'installments' ? `, em ${count} parcelas` : kind === 'monthly' ? ', todo mês' : ''}.`, { companyId: company.id });
        res.json({ success: true, criadas: created });
    }));

    /**
     * Muda só o que veio no corpo. `scope: 'next'` leva a mudança para as próximas da mesma série.
     * Conta paga nunca muda de valor, vencimento nem banco: para isso, desfaça o pagamento.
     */
    router.put('/bills/:id', route(async (req, res) => {
        const bill = await access.assertRow(req.user, 'bills', req.params.id);
        const { body } = req;
        const has = (k) => body[k] !== undefined;
        const paid = Boolean(bill.paid_date);
        if (paid && ['amount', 'due_date', 'bank_account_id'].some(has)) throw new HttpError(409, 'Esta conta já foi paga. Desfaça o pagamento para mudar valor, vencimento ou banco.');
        const toNext = body.scope === 'next' && Boolean(bill.series_id);

        await inTransaction(pool, async (conn) => {
            const patch = {};
            if (has('description')) { patch.description = text(body.description, 160); if (!patch.description) throw new HttpError(400, 'Escreva a descrição da conta.'); }
            if (has('category_id')) patch.category_id = await categoryOf(conn, body.category_id, bill.type);
            if (has('partner_id') || has('partner_name')) patch.partner_id = await partnerOf(conn, bill.company_id, body, bill.type);
            if (has('bank_account_id')) patch.bank_account_id = await optionalBank(conn, bill.company_id, body.bank_account_id);
            if (has('amount')) patch.amount = amountOf(body.amount);
            const own = { ...patch };
            if (has('notes')) own.notes = text(body.notes, 500) || null;
            if (has('due_date')) own.due_date = dayKey(body.due_date, 'o vencimento');
            if (has('competence')) own.competence = `${monthKey(body.competence, 'mês a que a conta pertence')}-01`;
            if (Object.keys(own).length === 0) return;
            const set = (values) => Object.keys(values).map((k) => `${k} = ?`).join(', ');
            // Confere de novo dentro do UPDATE: outra tela pode ter pago a conta neste meio-tempo.
            const [r] = await conn.query(`UPDATE bills SET ${set(own)} WHERE id = ?${paid ? '' : ' AND paid_date IS NULL'}`, [...Object.values(own), bill.id]);
            if (r.affectedRows === 0) throw new HttpError(409, 'Esta conta acabou de ser paga em outra tela. Atualize a página.');
            if (!toNext) return;

            const [[series]] = await conn.query('SELECT * FROM bill_series WHERE id = ? AND company_id = ?', [bill.series_id, bill.company_id]);
            const day = own.due_date ? Number(own.due_date.slice(8)) : null;
            const offset = own.competence ? monthsBetween(String(own.due_date ?? bill.due_date).slice(0, 7), own.competence.slice(0, 7)) : null;
            const [next] = await conn.query('SELECT id, due_date FROM bills WHERE series_id = ? AND installment > ? AND paid_date IS NULL', [bill.series_id, bill.installment]);
            for (const n of next) {
                const month = String(n.due_date).slice(0, 7);
                const values = { ...patch };
                if (day) values.due_date = dayInMonth(month, day);
                // Mensal: cada uma no seu mês. Parcelas: todas no mês da compra ou da venda.
                if (own.competence) values.competence = series.kind === 'MONTHLY' ? `${addMonths(month, offset)}-01` : own.competence;
                if (Object.keys(values).length > 0) await conn.query(`UPDATE bills SET ${set(values)} WHERE id = ?`, [...Object.values(values), n.id]);
            }
            if (series.kind === 'MONTHLY') {
                const model = { ...patch, ...(day ? { due_day: day } : {}), ...(offset !== null ? { competence_offset: offset } : {}) };
                if (Object.keys(model).length > 0) await conn.query(`UPDATE bill_series SET ${set(model)} WHERE id = ?`, [...Object.values(model), series.id]);
            }
        });
        await logAction(req.user, 'CONTA_ALTERADA', `${bill.description} (${brDay(String(bill.due_date))}) alterada${toNext ? ', com as próximas' : ''}.`, { companyId: bill.company_id });
        res.json({ success: true });
    }));

    router.delete('/bills/:id', route(async (req, res) => {
        const bill = await access.assertRow(req.user, 'bills', req.params.id);
        if (bill.paid_date) throw new HttpError(409, 'Esta conta já foi paga. Desfaça o pagamento antes de excluir.');
        const toNext = req.query.scope === 'next' && Boolean(bill.series_id);
        const removed = await inTransaction(pool, async (conn) => {
            const [r] = toNext
                ? await conn.query('DELETE FROM bills WHERE series_id = ? AND installment >= ? AND paid_date IS NULL', [bill.series_id, bill.installment])
                : await conn.query('DELETE FROM bills WHERE id = ? AND paid_date IS NULL', [bill.id]);
            if (toNext) {
                const [[series]] = await conn.query('SELECT * FROM bill_series WHERE id = ?', [bill.series_id]);
                if (series?.kind === 'MONTHLY') await conn.query('UPDATE bill_series SET last_month = ? WHERE id = ?', [`${addMonths(String(series.first_month).slice(0, 7), bill.installment - 2)}-01`, series.id]);
            }
            if (bill.series_id) await conn.query("DELETE s FROM bill_series s WHERE s.id = ? AND (s.kind = 'INSTALLMENTS' OR ?) AND NOT EXISTS (SELECT 1 FROM bills b WHERE b.series_id = s.id)", [bill.series_id, toNext]);
            return r.affectedRows;
        });
        await logAction(req.user, 'CONTA_EXCLUIDA', `${bill.description} (${brDay(String(bill.due_date))}, ${brl(bill.amount)}) excluída${toNext ? ', com as próximas' : ''}.`, { companyId: bill.company_id });
        res.json({ success: true, excluidas: removed });
    }));

    // ------------------------------------------------------------------ pagamento

    /**
     * Corpo: { date, amount, bank_account_id, rest }. Sem nada: hoje, pelo valor da conta, no banco dela.
     * Pagando menos, `rest: 'open'` deixa o que falta como uma conta nova; senão a diferença é desconto.
     */
    router.post('/bills/:id/pay', route(async (req, res) => {
        const bill = await access.assertRow(req.user, 'bills', req.params.id);
        const today = todayKey();
        const date = req.body.date ? dayKey(req.body.date, 'o dia do pagamento') : today;
        if (date > today) throw new HttpError(400, 'O dia do pagamento ainda não chegou.');
        const amount = req.body.amount === undefined ? num(bill.amount) : amountOf(req.body.amount);

        const bank = await inTransaction(pool, async (conn) => {
            let bankId = req.body.bank_account_id ?? bill.bank_account_id;
            if (!bankId) {
                const [banks] = await conn.query('SELECT id FROM bank_accounts WHERE company_id = ? AND is_active = 1', [bill.company_id]);
                if (banks.length !== 1) throw Object.assign(new HttpError(400, banks.length === 0 ? 'Cadastre primeiro um banco, com o saldo de hoje.' : 'Escolha de qual banco.'), { code: banks.length === 0 ? 'SEM_BANCO' : 'ESCOLHER_BANCO' });
                bankId = banks[0].id;
            }
            const row = await assertBank(conn, bill.company_id, bankId);
            const partial = req.body.rest === 'open' && toCents(amount) < toCents(bill.amount);
            const [r] = await conn.query(
                'UPDATE bills SET paid_date = ?, paid_amount = ?, amount = ?, bank_account_id = ? WHERE id = ? AND paid_date IS NULL',
                [date, amount, partial ? amount : bill.amount, row.id, bill.id],
            );
            if (r.affectedRows === 0) throw new HttpError(409, 'Esta conta já estava paga.');
            if (partial) {
                await conn.query(
                    'INSERT INTO bills (company_id, type, description, category_id, partner_id, bank_account_id, due_date, competence, amount, notes, created_by) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
                    [bill.company_id, bill.type, bill.description, bill.category_id, bill.partner_id, row.id, bill.due_date, bill.competence, fromCents(toCents(bill.amount) - toCents(amount)), `O que faltou de ${brl(bill.amount)}.`, req.user.id],
                );
            }
            return row;
        });
        await logAction(req.user, bill.type === 'REVENUE' ? 'CONTA_RECEBIDA' : 'CONTA_PAGA', `${bill.description}: ${brl(amount)} em ${brDay(date)}, ${bank.name}.`, { companyId: bill.company_id });
        // Pagamento de antes do saldo inicial já está dentro dele: a tela avisa que o saldo não mexeu.
        res.json({ success: true, banco: bank.name, antes_do_saldo: date < String(bank.opening_date) ? String(bank.opening_date) : null });
    }));

    router.post('/bills/:id/unpay', route(async (req, res) => {
        const bill = await access.assertRow(req.user, 'bills', req.params.id);
        const [r] = await pool.query('UPDATE bills SET paid_date = NULL, paid_amount = NULL WHERE id = ? AND paid_date IS NOT NULL', [bill.id]);
        if (r.affectedRows === 0) throw new HttpError(409, 'Esta conta não estava paga.');
        await logAction(req.user, 'PAGAMENTO_DESFEITO', `${bill.description}: ${brl(bill.paid_amount)} de ${brDay(String(bill.paid_date))} voltou a ficar em aberto.`, { companyId: bill.company_id });
        res.json({ success: true });
    }));

    // ------------------------------------------------------------------ começar pelos custos já cadastrados em Preços

    const loadSuggestions = async (companyId) => {
        const [[fixed], [[payroll]], [[prolabore]], [categories], [taken]] = await Promise.all([
            pool.query('SELECT id, name, amount FROM fixed_expenses WHERE company_id = ? AND amount > 0 ORDER BY id', [companyId]),
            pool.query('SELECT COUNT(*) AS pessoas, SUM(total_cost) AS total FROM payroll_expenses WHERE company_id = ?', [companyId]),
            pool.query('SELECT COUNT(*) AS pessoas, SUM(total_cost) AS total FROM prolabore_expenses WHERE company_id = ?', [companyId]),
            pool.query("SELECT id, name, dre_line FROM categories WHERE type = 'EXPENSE' AND dre_line IS NOT NULL AND name NOT LIKE '%(Balancete)' ORDER BY id"),
            pool.query('SELECT origin FROM bill_series WHERE company_id = ? AND origin IS NOT NULL AND last_month IS NULL', [companyId]),
        ]);
        return suggestionsFrom({ fixed, payroll, prolabore, categories, taken: new Set(taken.map((t) => t.origin)) });
    };

    router.get('/bills/from-costs', route(async (req, res) => {
        const company = await access.assertCompany(req.user, req.query.companyId);
        res.json(await loadSuggestions(company.id));
    }));

    /** items: [{ origin, amount, day, previous_month, category_id, bank_account_id }]. Vale da próxima cobrança em diante. */
    router.post('/bills/from-costs', route(async (req, res) => {
        const company = await access.assertCompany(req.user, req.body.companyId);
        const items = Array.isArray(req.body.items) ? req.body.items : [];
        const known = new Map((await loadSuggestions(company.id)).filter((s) => !s.ja_tem).map((s) => [s.origin, s]));
        if (items.length === 0 || items.some((i) => !known.has(i.origin)) || new Set(items.map((i) => i.origin)).size !== items.length) throw new HttpError(400, 'Escolha quais custos viram contas mensais.');
        const today = todayKey();
        await inTransaction(pool, async (conn) => {
            await startUsing(conn, company.id);
            for (const i of items) {
                const s = known.get(i.origin);
                const day = Number(i.day);
                if (!Number.isInteger(day) || day < 1 || day > 31) throw new HttpError(400, `Informe o dia do vencimento de ${s.nome}.`);
                await createMonthly(conn, company.id, {
                    type: 'EXPENSE', description: s.nome, origin: s.origin, amount: amountOf(i.amount ?? s.valor), due_day: day,
                    competence_offset: i.previous_month ? -1 : 0, first_month: nextMonthFor(today, day), last_month: null,
                    category_id: await categoryOf(conn, i.category_id ?? s.category_id, 'EXPENSE'),
                    bank_account_id: await optionalBank(conn, company.id, i.bank_account_id),
                });
            }
        });
        await logAction(req.user, 'CONTAS_DOS_CUSTOS', `${items.length} custo(s) de Preços viraram contas mensais em ${company.name}.`, { companyId: company.id });
        res.json({ success: true, criadas: items.length });
    }));

    return router;
};
