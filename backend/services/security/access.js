'use strict';

/**
 * Quem pode ver o quê. Toda rota que recebe uma empresa passa por aqui:
 * o administrador vê tudo; os demais, só as empresas de que são donos ou à
 * qual estão vinculados.
 */

const { HttpError } = require('../../lib/http');

const isAdmin = (user) => user?.role === 'SUPER_ADMIN';

const canAccess = (user, company) => Boolean(user) && Boolean(company) && (
    isAdmin(user)
    || (company.owner_id !== null && company.owner_id !== undefined && String(company.owner_id) === String(user.id))
    || (Boolean(user.company_id) && String(user.company_id) === String(company.id))
);

function createAccess(pool) {
    async function visibleCompanies(user) {
        const [rows] = isAdmin(user)
            ? await pool.query('SELECT * FROM companies ORDER BY name')
            : await pool.query('SELECT * FROM companies WHERE owner_id = ? OR id = ? ORDER BY name', [user.id, user.company_id || 0]);
        return rows;
    }

    /** Confere todas de uma vez e devolve as empresas na ordem pedida. */
    async function assertCompanies(user, ids) {
        const list = [...new Set((Array.isArray(ids) ? ids : [ids]).map(Number))];
        if (list.length === 0 || list.some((id) => !Number.isInteger(id) || id <= 0)) throw new HttpError(400, 'Informe a empresa.');
        const [rows] = await pool.query('SELECT * FROM companies WHERE id IN (?)', [list]);
        const byId = new Map(rows.map((c) => [Number(c.id), c]));
        return list.map((id) => {
            const company = byId.get(id);
            // Mesma resposta para "não existe" e "é de outro": não revela o que há no banco.
            if (!canAccess(user, company)) throw new HttpError(403, 'Você não tem acesso a esta empresa.');
            return company;
        });
    }

    const assertCompany = async (user, id) => (await assertCompanies(user, [id]))[0];

    /** ?companyId=14 ou ?groupId=3 → empresas que entram na conta. */
    async function assertScope(user, { companyId, groupId }) {
        if (groupId) {
            const companies = (await visibleCompanies(user)).filter((c) => String(c.group_id) === String(groupId));
            if (companies.length === 0) throw new HttpError(404, 'Este grupo não tem empresas.');
            return { group: true, companies, ids: companies.map((c) => c.id) };
        }
        const company = await assertCompany(user, companyId);
        return { group: false, companies: [company], ids: [company.id] };
    }

    const assertAdmin = (user) => {
        if (!isAdmin(user)) throw new HttpError(403, 'Só o administrador do sistema pode fazer isso.');
    };

    /** Lê uma linha pelo id e confere o acesso à empresa dela. */
    const ROW_TABLES = new Set(['partners', 'monthly_entries', 'bills', 'bank_accounts', 'bank_transfers']);
    async function assertRow(user, table, id) {
        if (!ROW_TABLES.has(table)) throw new Error(`Tabela não prevista: ${table}`);
        const [rows] = await pool.query(`SELECT * FROM ${table} WHERE id = ?`, [Number(id) || 0]);
        if (rows.length === 0) throw new HttpError(404, 'Registro não encontrado.');
        await assertCompany(user, rows[0].company_id);
        return rows[0];
    }

    return { visibleCompanies, assertCompanies, assertCompany, assertScope, assertAdmin, assertRow };
}

module.exports = { createAccess, canAccess, isAdmin };
