'use strict';

/**
 * Quem pode ver e mexer no quê. Toda rota que recebe uma empresa passa por aqui.
 *
 *   administrador do sistema  tudo
 *   equipe do escritório      as empresas do próprio escritório (users.office_id)
 *   cliente do escritório     a empresa ligada ao acesso dele (users.company_id)
 *   empresa sem escritório    quem cadastrou (companies.owner_id) e quem está ligado a ela
 *
 * Em empresa de escritório, ter cadastrado não dá acesso: quem sai da equipe
 * deixa de ver os clientes. E só a equipe grava os meses contábeis.
 */

const { HttpError } = require('../../lib/http');

const isAdmin = (user) => user?.role === 'SUPER_ADMIN';
/** Só a equipe tem `office_id`. O cliente chega ao escritório pela empresa dele. */
const isStaff = (user) => Boolean(user?.office_id) && (user.role === 'ADMIN' || user.role === 'MANAGER');
/** A quem pertence, no histórico, o que a pessoa fez no próprio acesso (entrar, trocar a senha). */
const placeOf = (user) => (isAdmin(user) ? {} : isStaff(user) ? { officeId: user.office_id } : { companyId: user.company_id });
const same = (a, b) => a !== null && a !== undefined && a !== '' && String(a) === String(b);

const canAccess = (user, company) => {
    if (!user || !company) return false;
    if (isAdmin(user)) return true;
    if (isStaff(user) && same(company.office_id, user.office_id)) return true;
    if (same(company.id, user.company_id)) return true;
    return !company.office_id && same(company.owner_id, user.id);
};

/** Gravar, importar ou excluir mês. O cliente do escritório vê o resultado, mas quem lança é a contabilidade. */
const canWriteBooks = (user, company) => canAccess(user, company) && user.role !== 'CLIENT'
    && (isAdmin(user) || !company.office_id || (isStaff(user) && same(company.office_id, user.office_id)));

/** Mudar o cadastro (nome, CNPJ, regime): na empresa de escritório, só a equipe. */
const canManage = (user, company) => canWriteBooks(user, company);

const EXTRAS = Object.freeze({ precos: 'Preços', caixa: 'Caixa' });
const on = (v) => Number(v) === 1;
/** Extras ligados na empresa. No escritório, só vale o que ele contratou. */
const extrasOf = (c) => Object.fromEntries(Object.keys(EXTRAS).map((k) => [k, on(c[`extra_${k}`] ?? 1) && (!c.office_id || on(c[`office_${k}`] ?? 1))]));

/** O que a tela recebe de uma empresa, já com o que esta pessoa pode fazer nela. */
const forScreen = (user, c) => ({
    id: c.id, name: c.name, trade_name: c.trade_name, tax_id: c.tax_id, tax_regime: c.tax_regime, group_id: c.group_id, owner_id: c.owner_id,
    office_id: c.office_id ?? null, office_name: c.office_name ?? null, accounting_system: c.accounting_system ?? null, bills_from: c.bills_from ?? null,
    extras: extrasOf(c), office_extras: c.office_id ? { precos: on(c.office_precos ?? 1), caixa: on(c.office_caixa ?? 1) } : null,
    can_write: canWriteBooks(user, c), can_manage: canManage(user, c),
});

const COMPANY_SQL = `SELECT c.*, o.name AS office_name, o.extra_precos AS office_precos, o.extra_caixa AS office_caixa
    FROM companies c LEFT JOIN offices o ON o.id = c.office_id`;

function createAccess(pool) {
    async function visibleCompanies(user) {
        const [where, values] = isAdmin(user) ? ['', []]
            : isStaff(user) ? ['WHERE c.office_id = ? OR c.id = ? OR (c.office_id IS NULL AND c.owner_id = ?)', [user.office_id, user.company_id || 0, user.id]]
                : ['WHERE c.id = ? OR (c.office_id IS NULL AND c.owner_id = ?)', [user.company_id || 0, user.id]];
        const [rows] = await pool.query(`${COMPANY_SQL} ${where} ORDER BY c.name`, values);
        // A mesma regra de novo, em código: se a consulta um dia errar, nada de outra pessoa sai daqui.
        return rows.filter((c) => canAccess(user, c));
    }

    /** Confere todas de uma vez e devolve as empresas na ordem pedida. */
    async function assertCompanies(user, ids) {
        const list = [...new Set((Array.isArray(ids) ? ids : [ids]).map(Number))];
        if (list.length === 0 || list.some((id) => !Number.isInteger(id) || id <= 0)) throw new HttpError(400, 'Informe a empresa.');
        const [rows] = await pool.query(`${COMPANY_SQL} WHERE c.id IN (?)`, [list]);
        const byId = new Map(rows.map((c) => [Number(c.id), c]));
        return list.map((id) => {
            const company = byId.get(id);
            // Mesma resposta para "não existe" e "é de outro": não revela o que há no banco.
            if (!canAccess(user, company)) throw new HttpError(403, 'Você não tem acesso a esta empresa.');
            return company;
        });
    }

    const assertCompany = async (user, id) => (await assertCompanies(user, [id]))[0];

    async function assertBooks(user, id) {
        const company = await assertCompany(user, id);
        if (!canWriteBooks(user, company)) throw new HttpError(403, `Quem lança os meses desta empresa é a contabilidade${company.office_name ? ` (${company.office_name})` : ''}.`);
        return company;
    }

    async function assertManage(user, id) {
        const company = await assertCompany(user, id);
        if (!canManage(user, company)) throw new HttpError(403, 'O cadastro desta empresa é da contabilidade. Peça a mudança a ela.');
        return company;
    }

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

    const base = { visibleCompanies, assertCompanies, assertCompany, assertBooks, assertManage, assertScope, assertAdmin, assertRow };

    /** As mesmas conferências e, além delas, o extra ligado na empresa. Esconder no menu não basta: é um item pago. */
    function withExtra(extra) {
        const assertOn = (company) => {
            if (!extrasOf(company)[extra]) throw Object.assign(new HttpError(403, `${EXTRAS[extra]} é um extra e não está ligado nesta empresa.`), { code: 'EXTRA_DESLIGADO' });
            return company;
        };
        return {
            ...base,
            assertCompanies: async (user, ids) => (await assertCompanies(user, ids)).map(assertOn),
            assertCompany: async (user, id) => assertOn(await assertCompany(user, id)),
            assertScope: async (user, params) => {
                const scope = await assertScope(user, params);
                const companies = scope.group ? scope.companies.filter((c) => extrasOf(c)[extra]) : scope.companies.map(assertOn);
                if (companies.length === 0) assertOn(scope.companies[0]);
                return { ...scope, companies, ids: companies.map((c) => c.id) };
            },
            assertRow: async (user, table, id) => {
                const row = await assertRow(user, table, id);
                assertOn(await assertCompany(user, row.company_id));
                return row;
            },
        };
    }

    return { ...base, withExtra };
}

module.exports = { createAccess, canAccess, canWriteBooks, canManage, forScreen, isAdmin, isStaff, placeOf, extrasOf, EXTRAS };
