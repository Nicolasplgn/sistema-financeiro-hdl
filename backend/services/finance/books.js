'use strict';

/**
 * Gravação dos meses contábeis. A tela, a importação de um arquivo e a de muitos
 * passam por aqui, para valer sempre a mesma regra: mês com valores só é trocado
 * com um "sim" explícito, e o pedido do cliente fecha quando o mês chega.
 */

const { HttpError, num, text, idOrNull } = require('../../lib/http');
const { createMonths } = require('./months');
const { lineOf } = require('./lines');

/** Colunas de valor do mês. Tudo que grava um lançamento passa por esta lista. */
const VALUE_COLUMNS = Object.freeze([
    'revenue_product', 'revenue_resale', 'revenue_service', 'revenue_rent', 'revenue_other',
    'tax_icms', 'tax_difal', 'tax_iss', 'tax_pis', 'tax_cofins', 'tax_csll', 'tax_irpj', 'tax_additional_irpj', 'tax_fust', 'tax_funtell',
    'purchases_total', 'expenses_total', 'patrimonial_movements',
]);

/**
 * Uma categoria por linha do resultado para as contas do balancete. Já nascem com
 * a linha: a DRE usa o que a pessoa conferiu, sem adivinhar de novo pelo nome.
 */
const BALANCETE_CATEGORIES = Object.freeze({
    rec_produtos: 'Venda de produção própria (Balancete)', rec_mercadorias: 'Venda de mercadorias (Balancete)', rec_servicos: 'Venda de serviços (Balancete)',
    rec_alugueis: 'Aluguéis recebidos (Balancete)', rec_financeiras: 'Receitas financeiras (Balancete)', outras_receitas: 'Receitas fora da venda (Balancete)',
    custo_vendas: 'Custo do que é vendido (Balancete)', desp_pessoal: 'Despesas com pessoal (Balancete)', desp_comerciais: 'Despesas comerciais (Balancete)',
    desp_administrativas: 'Despesas administrativas (Balancete)', desp_tributarias: 'Taxas e alvarás (Balancete)', desp_financeiras: 'Despesas financeiras (Balancete)',
    ded_icms: 'ICMS ou DAS sobre a venda (Balancete)', ded_difal: 'DIFAL sobre a venda (Balancete)', ded_pis: 'PIS sobre a venda (Balancete)', ded_cofins: 'COFINS sobre a venda (Balancete)',
    ded_iss: 'ISS sobre a venda (Balancete)', ded_telecom: 'FUST e FUNTTEL (Balancete)', irpj: 'IRPJ sobre o lucro (Balancete)', csll: 'CSLL sobre o lucro (Balancete)',
});

const lastDay = (month) => `${month}-${String(new Date(Number(month.slice(0, 4)), Number(month.slice(5, 7)), 0).getDate()).padStart(2, '0')}`;
const monthLabel = (month) => month.split('-').reverse().join('/');
const isConfirmed = (v) => v === true || v === 'true' || v === '1';
/** Todas as colunas; as que não vieram entram como zero. */
const fullColumns = (values) => Object.fromEntries(VALUE_COLUMNS.map((c) => [c, num(values[c])]));
const filledError = (message) => Object.assign(new HttpError(409, message), { code: 'MES_PREENCHIDO' });

function createBooks(pool) {
    const months = createMonths(pool);

    const inTransaction = async (work) => {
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

    const findEntry = async (companyId, month, conn = pool) => {
        const [rows] = await conn.execute('SELECT * FROM monthly_entries WHERE company_id = ? AND period_start = ?', [companyId, `${month}-01`]);
        return rows[0] ?? null;
    };

    /** O mês chegou: o pedido do cliente se fecha junto, na mesma transação. */
    const closeRequest = (conn, companyId, month) => conn.execute(
        "UPDATE month_requests SET open_month = NULL, closed_at = NOW(), outcome = 'ENTREGUE' WHERE company_id = ? AND open_month = ?",
        [companyId, `${month}-01`],
    );

    /** Grava as colunas de um mês (cria ou atualiza) e devolve o id. */
    const saveEntry = async (conn, companyId, month, columns, notes) => {
        const existing = await findEntry(companyId, month, conn);
        const names = Object.keys(columns);
        await closeRequest(conn, companyId, month);
        if (existing) {
            await conn.query(`UPDATE monthly_entries SET ${[...names, 'notes'].map((c) => `${c} = ?`).join(', ')} WHERE id = ?`, [...names.map((c) => columns[c]), notes, existing.id]);
            return existing.id;
        }
        const [r] = await conn.query(
            `INSERT INTO monthly_entries (company_id, period_start, period_end, notes${names.map((c) => `, ${c}`).join('')}) VALUES (?, ?, ?, ?${names.map(() => ', ?').join('')})`,
            [companyId, `${month}-01`, lastDay(month), notes, ...names.map((c) => columns[c])],
        );
        return r.insertId;
    };

    /** O número do parceiro vem da tela: sem conferir, daria para apontar para o de outra empresa e ler o nome dele no ranking. */
    const assertPartners = async (conn, companyId, details) => {
        const ids = [...new Set(details.map((d) => idOrNull(d.partner_id)).filter(Boolean))];
        if (ids.length === 0) return;
        const [own] = await conn.query('SELECT id FROM partners WHERE company_id = ? AND id IN (?)', [companyId, ids]);
        if (own.length !== ids.length) throw new HttpError(400, 'Uma das contas aponta para um cliente ou fornecedor que não é desta empresa.');
    };

    const replaceDetails = async (conn, companyId, entryId, details) => {
        await assertPartners(conn, companyId, details);
        await conn.execute('DELETE FROM entry_details WHERE entry_id = ?', [entryId]);
        if (details.length === 0) return;
        await conn.query('INSERT INTO entry_details (entry_id, partner_id, category_id, type, amount, description) VALUES ?', [
            details.map((d) => [entryId, idOrNull(d.partner_id), idOrNull(d.category_id), d.type === 'REVENUE' ? 'REVENUE' : 'EXPENSE', num(d.amount), text(d.description, 255)]),
        ]);
    };

    /** Dos meses pedidos, os que hoje são a soma das contas do Caixa. */
    const fromBills = async (companyId, list) => {
        const derived = new Set((await months.entries([companyId])).filter((e) => e.origem === 'contas').map((e) => String(e.period_start).slice(0, 7)));
        return list.filter((m) => derived.has(m));
    };

    /** Importar por cima de um mês com valores exige um "sim" explícito. */
    const assertCanOverwrite = async (companyId, list, confirmed) => {
        if (confirmed) return;
        const filled = [];
        for (const m of list) if (await findEntry(companyId, m)) filled.push(monthLabel(m));
        const summed = (await fromBills(companyId, list)).map(monthLabel);
        const warnings = [
            filled.length > 0 && `${filled.join(', ')} já ${filled.length === 1 ? 'tem valores lançados, que serão trocados' : 'têm valores lançados, que serão trocados'} pelos do arquivo.`,
            summed.length > 0 && `${summed.join(', ')} hoje ${summed.length === 1 ? 'é a soma' : 'são a soma'} das contas do Caixa e ${summed.length === 1 ? 'passa' : 'passam'} a usar os totais do arquivo. As contas continuam no Caixa.`,
        ].filter(Boolean);
        if (warnings.length > 0) throw filledError(warnings.join(' '));
    };

    const ensureCategories = async (conn, list) => {
        const ids = new Map();
        for (const { name, type, dre_line = null } of list) {
            const find = async () => (await conn.execute('SELECT id FROM categories WHERE name = ? AND type = ? LIMIT 1', [name, type]))[0][0];
            let row = await find();
            if (!row) {
                await conn.execute('INSERT IGNORE INTO categories (name, type, dre_line) VALUES (?, ?, ?)', [name, type, dre_line]);
                row = await find();
            }
            ids.set(name, row.id);
        }
        return ids;
    };

    /** Grava um balancete já conferido: { columns, details } de services/import/balancete.resolve. */
    const saveBalancete = async (conn, companyId, month, { columns, details }) => {
        const used = [...new Map(details.map((d) => [d.line, { name: BALANCETE_CATEGORIES[d.line], type: lineOf(d.type, d.line).type, dre_line: d.line }])).values()];
        const ids = await ensureCategories(conn, used);
        const entryId = await saveEntry(conn, companyId, month, fullColumns(columns), 'Balancete importado');
        await replaceDetails(conn, companyId, entryId, details.map((d) => ({ ...d, category_id: ids.get(BALANCETE_CATEGORIES[d.line]) })));
        return entryId;
    };

    return { months, inTransaction, findEntry, saveEntry, replaceDetails, fromBills, assertCanOverwrite, ensureCategories, saveBalancete };
}

module.exports = { createBooks, fullColumns, monthLabel, isConfirmed, filledError, VALUE_COLUMNS };
