'use strict';

/**
 * Os meses de uma ou mais empresas, venham de onde vierem. Toda tela lê os meses
 * por aqui, e só por aqui. Para cada empresa e mês vale UMA origem:
 *   'totais' = alguém digitou ou importou os valores (monthly_entries)
 *   'contas' = ninguém digitou; o mês é a soma das contas do Caixa
 * Os dois nunca se somam.
 */

const { todayKey, dayInMonth } = require('../../lib/dates');
const { monthsFromBills } = require('./bills');

const FIRST = '2000-01';
const LAST = '2100-12';

const BILLS_SQL = `
    SELECT b.id, b.company_id, b.type, b.description, b.amount, b.competence, b.due_date, b.paid_date, b.paid_amount, b.partner_id,
           c.name AS category_name, c.dre_line, p.name AS partner_name
    FROM bills b
    LEFT JOIN categories c ON c.id = b.category_id
    LEFT JOIN partners p ON p.id = b.partner_id AND p.company_id = b.company_id`;

function createMonths(pool, { today = todayKey } = {}) {
    /** Linhas no formato de monthly_entries, em ordem de mês. */
    async function entries(ids, from = FIRST, to = LAST) {
        const [typed] = await pool.query(
            // Os lançamentos são gravados no dia 1º de cada mês.
            'SELECT * FROM monthly_entries WHERE company_id IN (?) AND period_start BETWEEN ? AND ? ORDER BY period_start',
            [ids, `${from}-01`, `${to}-01`],
        );
        const rows = typed.map((e) => ({ ...e, origem: 'totais', parcial: false }));

        const [companies] = await pool.query('SELECT id, bills_from FROM companies WHERE id IN (?)', [ids]);
        const starts = new Map(companies.filter((c) => c.bills_from).map((c) => [String(c.id), String(c.bills_from).slice(0, 7)]));
        if (starts.size === 0) return rows;
        const [bills] = await pool.query(
            `${BILLS_SQL} WHERE b.company_id IN (?) AND (b.competence BETWEEN ? AND ? OR (b.paid_amount <> b.amount AND b.paid_date BETWEEN ? AND ?))`,
            [ids, `${from}-01`, `${to}-01`, `${from}-01`, dayInMonth(to, 31)],
        );
        const derived = monthsFromBills({
            bills, starts, today: today(), from, to,
            typed: new Set(typed.map((e) => `${e.company_id}|${String(e.period_start).slice(0, 7)}`)),
        });
        if (derived.length === 0) return rows;
        return [...rows, ...derived].sort((a, b) => (String(a.period_start) < String(b.period_start) ? -1 : String(a.period_start) > String(b.period_start) ? 1 : 0));
    }

    /** O detalhamento, conta por conta, dos meses devolvidos por `entries`. */
    async function details(rows) {
        const typedIds = rows.filter((e) => e.origem !== 'contas').map((e) => e.id);
        const derived = rows.filter((e) => e.origem === 'contas').flatMap((e) => e.detalhes);
        if (typedIds.length === 0) return derived;
        const [typed] = await pool.query(
            `SELECT ed.entry_id, ed.type, ed.amount, ed.description, ed.partner_id, c.name AS category_name, c.dre_line, p.name AS partner_name
             FROM entry_details ed
             JOIN monthly_entries me ON me.id = ed.entry_id
             LEFT JOIN categories c ON c.id = ed.category_id
             LEFT JOIN partners p ON p.id = ed.partner_id AND p.company_id = me.company_id
             WHERE ed.entry_id IN (?) ORDER BY ed.id`,
            [typedIds],
        );
        return [...typed, ...derived];
    }

    /** Primeiro mês com dados e os anos que têm algum, do mais novo ao mais antigo. */
    const span = (rows) => {
        const months = rows.map((e) => String(e.period_start).slice(0, 7)).sort();
        return { primeiro: months[0] ?? null, anos: [...new Set(months.map((m) => Number(m.slice(0, 4))))].reverse() };
    };

    return { entries, details, span };
}

module.exports = { createMonths, BILLS_SQL };
