'use strict';

/** Caixa: saldo de cada banco, previsão, extrato e transferências. */

const express = require('express');
const { HttpError, route, num, text, monthKey } = require('../lib/http');
const { todayKey, addDays, dayKey, dayInMonth, brDay } = require('../lib/dates');
const { toCents, fromCents, forecast } = require('../services/finance/bills');
const { buildStatement } = require('../services/finance/statement');
const { assertBank, bankBalances, topUp, inTransaction } = require('../services/finance/ledger');

const brl = (v) => num(v).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' }).replace(/\u00a0/g, ' ');

module.exports = function createCashRouter({ pool, access, logAction }) {
    const router = express.Router();

    /** Quanto tem, quanto entra, quanto sai e o dia mais apertado. ?companyId ou ?groupId, &days=30, &items=1 */
    router.get('/cash', route(async (req, res) => {
        const scope = await access.assertScope(req.user, req.query);
        const days = [30, 60, 90].includes(Number(req.query.days)) ? Number(req.query.days) : 30;
        const today = todayKey();
        await topUp(pool, scope.ids);
        const [banks, [open], [[any]]] = await Promise.all([
            bankBalances(pool, scope.ids, today),
            pool.query('SELECT id, company_id, type, description, due_date, amount FROM bills WHERE company_id IN (?) AND paid_date IS NULL AND due_date <= ? ORDER BY due_date, id', [scope.ids, addDays(today, days)]),
            pool.query('SELECT EXISTS (SELECT 1 FROM bills WHERE company_id IN (?)) AS contas', [scope.ids]),
        ]);
        const balance = fromCents(banks.reduce((a, b) => a + toCents(b.saldo), 0));
        const companyName = new Map(scope.companies.map((c) => [String(c.id), c.trade_name || c.name]));
        res.json({
            hoje: today,
            tem_contas: Boolean(Number(any.contas)),
            bancos: banks.filter((b) => Number(b.is_active)).map((b) => ({ id: b.id, nome: b.name, saldo: b.saldo, ...(scope.group ? { empresa: companyName.get(String(b.company_id)) } : {}) })),
            saldo: balance,
            ...forecast({ today, balance, bills: open, days }),
            ...(req.query.items ? { itens: open.map((b) => ({ id: b.id, type: b.type, description: b.description, due_date: b.due_date, amount: num(b.amount) })) } : {}),
        });
    }));

    /** Extrato de um mês, de todos os bancos ou de um só. */
    router.get('/statement', route(async (req, res) => {
        const company = await access.assertCompany(req.user, req.query.companyId);
        const month = monthKey(req.query.month);
        const from = `${month}-01`;
        const to = dayInMonth(month, 31);
        const [all] = await pool.query('SELECT * FROM bank_accounts WHERE company_id = ? ORDER BY is_active DESC, id', [company.id]);
        const banks = req.query.bankId ? all.filter((b) => String(b.id) === String(req.query.bankId)) : all;
        if (req.query.bankId && banks.length === 0) throw new HttpError(404, 'Banco não encontrado.');
        const chosen = new Set(banks.map((b) => String(b.id)));
        const [before, [bills], [transfers]] = await Promise.all([
            bankBalances(pool, [company.id], addDays(from, -1)),
            pool.query(
                `SELECT b.id, b.type, b.description, b.paid_date, b.paid_amount, b.bank_account_id, c.name AS category_name, p.name AS partner_name
                 FROM bills b LEFT JOIN categories c ON c.id = b.category_id LEFT JOIN partners p ON p.id = b.partner_id AND p.company_id = b.company_id
                 WHERE b.company_id = ? AND b.paid_date BETWEEN ? AND ? ORDER BY b.paid_date, b.id`,
                [company.id, from, to],
            ),
            pool.query(
                `SELECT t.*, f.name AS from_name, d.name AS to_name FROM bank_transfers t
                 LEFT JOIN bank_accounts f ON f.id = t.from_account_id LEFT JOIN bank_accounts d ON d.id = t.to_account_id
                 WHERE t.company_id = ? AND t.transfer_date BETWEEN ? AND ? ORDER BY t.transfer_date, t.id`,
                [company.id, from, to],
            ),
        ]);
        const opening = fromCents(before.filter((b) => chosen.has(String(b.id))).reduce((a, b) => a + toCents(b.saldo), 0));
        res.json({ mes: month, bancos: all.map((b) => ({ id: b.id, nome: b.name })), ...buildStatement({ opening, banks, bills, transfers, from, to }) });
    }));

    // ------------------------------------------------------------------ bancos

    const openingFrom = (body, today) => {
        const day = body.opening_date === undefined || body.opening_date === '' ? today : dayKey(body.opening_date, 'o dia do saldo inicial');
        if (day > today) throw new HttpError(400, 'O dia do saldo inicial ainda não chegou.');
        return day;
    };
    const moneyOf = (v) => {
        const cents = toCents(v);
        if (Math.abs(cents) > 1e13) throw new HttpError(400, 'Este valor é grande demais.');
        return fromCents(cents);
    };

    router.get('/banks', route(async (req, res) => {
        const company = await access.assertCompany(req.user, req.query.companyId);
        const [banks, [uses]] = await Promise.all([
            bankBalances(pool, [company.id]),
            pool.query(
                `SELECT a.id, (SELECT COUNT(*) FROM bills b WHERE b.bank_account_id = a.id AND b.paid_date IS NOT NULL)
                    + (SELECT COUNT(*) FROM bank_transfers t WHERE t.from_account_id = a.id OR t.to_account_id = a.id) AS movimentos
                 FROM bank_accounts a WHERE a.company_id = ?`,
                [company.id],
            ),
        ]);
        const byId = new Map(uses.map((u) => [String(u.id), Number(u.movimentos)]));
        res.json(banks.map((b) => ({ id: b.id, name: b.name, opening_balance: num(b.opening_balance), opening_date: b.opening_date, is_active: Boolean(Number(b.is_active)), saldo: b.saldo, movimentos: byId.get(String(b.id)) ?? 0 })));
    }));

    router.post('/banks', route(async (req, res) => {
        const company = await access.assertCompany(req.user, req.body.companyId);
        const name = text(req.body.name, 80);
        if (!name) throw new HttpError(400, 'Informe o nome do banco.');
        const balance = moneyOf(req.body.opening_balance);
        const [r] = await pool.query('INSERT INTO bank_accounts (company_id, name, opening_balance, opening_date) VALUES (?, ?, ?, ?)', [company.id, name, balance, openingFrom(req.body, todayKey())]);
        await logAction(req.user, 'BANCO_CRIADO', `${name} cadastrado em ${company.name}, com saldo de ${brl(balance)}.`, { companyId: company.id });
        res.json({ success: true, id: r.insertId });
    }));

    router.put('/banks/:id', route(async (req, res) => {
        const bank = await access.assertRow(req.user, 'bank_accounts', req.params.id);
        const { body } = req;
        const name = body.name === undefined ? bank.name : text(body.name, 80);
        if (!name) throw new HttpError(400, 'Informe o nome do banco.');
        const active = body.is_active === undefined ? Number(bank.is_active) : Number(Boolean(body.is_active));
        if (Number(bank.is_active) && !active) {
            const own = (await bankBalances(pool, [bank.company_id])).find((b) => String(b.id) === String(bank.id));
            if (own && toCents(own.saldo) !== 0) throw new HttpError(409, `${bank.name} ainda tem ${brl(own.saldo)}. Transfira ou acerte o saldo para zero antes de arquivar.`);
        }
        await pool.query('UPDATE bank_accounts SET name = ?, opening_balance = ?, opening_date = ?, is_active = ? WHERE id = ?', [
            name,
            body.opening_balance === undefined ? bank.opening_balance : moneyOf(body.opening_balance),
            body.opening_date === undefined ? bank.opening_date : openingFrom(body, todayKey()),
            active,
            bank.id,
        ]);
        await logAction(req.user, 'BANCO_ALTERADO', `${name} alterado.`, { companyId: bank.company_id });
        res.json({ success: true });
    }));

    router.delete('/banks/:id', route(async (req, res) => {
        const bank = await access.assertRow(req.user, 'bank_accounts', req.params.id);
        const [[{ usos }]] = await pool.query(
            'SELECT (SELECT COUNT(*) FROM bills WHERE bank_account_id = ? AND paid_date IS NOT NULL) + (SELECT COUNT(*) FROM bank_transfers WHERE from_account_id = ? OR to_account_id = ?) AS usos',
            [bank.id, bank.id, bank.id],
        );
        if (Number(usos) > 0) throw new HttpError(409, `${bank.name} já tem movimento. Arquive em vez de excluir, para o extrato não perder nada.`);
        await inTransaction(pool, async (conn) => {
            await conn.query('UPDATE bills SET bank_account_id = NULL WHERE bank_account_id = ?', [bank.id]);
            await conn.query('UPDATE bill_series SET bank_account_id = NULL WHERE bank_account_id = ?', [bank.id]);
            await conn.query('DELETE FROM bank_accounts WHERE id = ?', [bank.id]);
        });
        await logAction(req.user, 'BANCO_EXCLUIDO', `${bank.name} excluído.`, { companyId: bank.company_id });
        res.json({ success: true });
    }));

    /** O banco mostra outro número: registra a diferença de hoje como acerto, fora do resultado. */
    router.post('/banks/:id/adjust', route(async (req, res) => {
        const bank = await access.assertRow(req.user, 'bank_accounts', req.params.id);
        if (req.body.balance === undefined || req.body.balance === '') throw new HttpError(400, 'Informe o saldo que aparece no banco.');
        const own = (await bankBalances(pool, [bank.company_id])).find((b) => String(b.id) === String(bank.id));
        const diff = toCents(moneyOf(req.body.balance)) - toCents(own.saldo);
        if (diff === 0) throw new HttpError(400, 'O saldo já é este.');
        await pool.query(
            'INSERT INTO bank_transfers (company_id, from_account_id, to_account_id, amount, transfer_date, description, created_by) VALUES (?, ?, ?, ?, ?, ?, ?)',
            [bank.company_id, diff < 0 ? bank.id : null, diff > 0 ? bank.id : null, fromCents(Math.abs(diff)), todayKey(), text(req.body.description, 160) || 'Acerto de saldo', req.user.id],
        );
        await logAction(req.user, 'SALDO_ACERTADO', `${bank.name}: de ${brl(own.saldo)} para ${brl(req.body.balance)}.`, { companyId: bank.company_id });
        res.json({ success: true, diferenca: fromCents(diff) });
    }));

    // ------------------------------------------------------------------ transferências

    router.post('/transfers', route(async (req, res) => {
        const company = await access.assertCompany(req.user, req.body.companyId);
        const amount = moneyOf(req.body.amount);
        if (amount <= 0) throw new HttpError(400, 'Informe um valor maior que zero.');
        const date = req.body.date ? dayKey(req.body.date, 'o dia da transferência') : todayKey();
        if (date > todayKey()) throw new HttpError(400, 'O dia da transferência ainda não chegou.');
        const from = await assertBank(pool, company.id, req.body.from_account_id);
        const to = await assertBank(pool, company.id, req.body.to_account_id);
        if (String(from.id) === String(to.id)) throw new HttpError(400, 'Escolha dois bancos diferentes.');
        const [r] = await pool.query(
            'INSERT INTO bank_transfers (company_id, from_account_id, to_account_id, amount, transfer_date, description, created_by) VALUES (?, ?, ?, ?, ?, ?, ?)',
            [company.id, from.id, to.id, amount, date, text(req.body.description, 160) || null, req.user.id],
        );
        await logAction(req.user, 'TRANSFERENCIA', `${brl(amount)} de ${from.name} para ${to.name} em ${brDay(date)}.`, { companyId: company.id });
        res.json({ success: true, id: r.insertId });
    }));

    router.delete('/transfers/:id', route(async (req, res) => {
        const row = await access.assertRow(req.user, 'bank_transfers', req.params.id);
        await pool.query('DELETE FROM bank_transfers WHERE id = ?', [row.id]);
        await logAction(req.user, 'TRANSFERENCIA_EXCLUIDA', `${row.description || 'Transferência'} de ${brl(row.amount)} (${brDay(String(row.transfer_date))}) excluída.`, { companyId: row.company_id });
        res.json({ success: true });
    }));

    return router;
};
