'use strict';

/** Consultas do Caixa usadas por mais de uma rota: vínculos, bancos e contas mensais. */

const { HttpError, idOrNull } = require('../../lib/http');
const { addMonths, todayKey } = require('../../lib/dates');
const { planMonthly } = require('./bills');

/** Quantos meses à frente as contas mensais ficam criadas. */
const HORIZON = 12;

/**
 * Banco, cliente e fornecedor chegam da tela como número. Sem conferir, daria para
 * apontar para os de outra empresa e ler o nome deles.
 */
async function assertBank(conn, companyId, id) {
    const bankId = idOrNull(id);
    const [rows] = bankId ? await conn.query('SELECT * FROM bank_accounts WHERE id = ? AND company_id = ?', [bankId, companyId]) : [[]];
    if (rows.length === 0) throw new HttpError(400, 'Escolha um banco desta empresa.');
    if (!Number(rows[0].is_active)) throw new HttpError(400, `${rows[0].name} está arquivado.`);
    return rows[0];
}

async function assertPartner(conn, companyId, id) {
    const [rows] = await conn.query('SELECT id FROM partners WHERE id = ? AND company_id = ?', [idOrNull(id), companyId]);
    if (rows.length === 0) throw new HttpError(400, 'Este cliente ou fornecedor não é desta empresa.');
    return rows[0].id;
}

/** Bancos com o saldo no fim do dia pedido (hoje, por padrão). */
async function bankBalances(pool, companyIds, day = todayKey()) {
    const [rows] = await pool.query(
        `SELECT a.*, a.opening_balance
            + COALESCE((SELECT SUM(CASE WHEN b.type = 'REVENUE' THEN b.paid_amount ELSE -b.paid_amount END) FROM bills b WHERE b.bank_account_id = a.id AND b.paid_date BETWEEN a.opening_date AND ?), 0)
            + COALESCE((SELECT SUM(t.amount) FROM bank_transfers t WHERE t.to_account_id = a.id AND t.transfer_date BETWEEN a.opening_date AND ?), 0)
            - COALESCE((SELECT SUM(t.amount) FROM bank_transfers t WHERE t.from_account_id = a.id AND t.transfer_date BETWEEN a.opening_date AND ?), 0) AS saldo
         FROM bank_accounts a WHERE a.company_id IN (?) AND a.opening_date <= ? ORDER BY a.is_active DESC, a.id`,
        [day, day, day, companyIds, day],
    );
    return rows.map((r) => ({ ...r, saldo: Number(r.saldo) }));
}

/** Cria as ocorrências que faltam de uma conta mensal. Repetir não duplica: a chave é (série, ocorrência). */
async function generateMonthly(conn, series, until) {
    const plan = planMonthly(series, until);
    if (plan.length === 0) return 0;
    await conn.query(
        'INSERT IGNORE INTO bills (company_id, type, description, category_id, partner_id, bank_account_id, amount, series_id, installment, due_date, competence) VALUES ?',
        [plan.map((p) => [series.company_id, series.type, series.description, series.category_id, series.partner_id, series.bank_account_id, series.amount, series.id, p.installment, p.due_date, `${p.competence}-01`])],
    );
    // Lembrar até onde gerou é o que impede uma ocorrência excluída de voltar.
    await conn.query('UPDATE bill_series SET generated_until = ? WHERE id = ?', [`${plan[plan.length - 1].due_date.slice(0, 7)}-01`, series.id]);
    return plan.length;
}

/** Com o tempo passando, completa o ano à frente das contas mensais. */
async function topUp(pool, companyIds) {
    const until = addMonths(todayKey().slice(0, 7), HORIZON);
    const [series] = await pool.query(
        `SELECT * FROM bill_series WHERE company_id IN (?) AND kind = 'MONTHLY' AND generated_until < ? AND (last_month IS NULL OR generated_until < last_month)`,
        [companyIds, `${until}-01`],
    );
    for (const s of series) await generateMonthly(pool, s, until);
}

const inTransaction = async (pool, work) => {
    const conn = await pool.getConnection();
    try {
        await conn.beginTransaction();
        const result = await work(conn);
        await conn.commit();
        return result;
    } catch (error) {
        await conn.rollback();
        throw error;
    } finally {
        conn.release();
    }
};

module.exports = { HORIZON, assertBank, assertPartner, bankBalances, generateMonthly, topUp, inTransaction };
