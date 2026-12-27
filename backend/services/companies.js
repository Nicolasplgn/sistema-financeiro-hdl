'use strict';

/** Regras do cadastro de empresas, as mesmas na tela e na planilha: campos, CNPJ repetido e limite contratado. */

const { HttpError, text, idOrNull } = require('../lib/http');
const { cnpjKey } = require('../lib/cnpj');
const { isAdmin, isStaff } = require('./security/access');

const REGIMES = Object.freeze({ SIMPLES: 'Simples Nacional', LUCRO_PRESUMIDO: 'Lucro Presumido', LUCRO_REAL: 'Lucro Real' });
/** De onde vem o balancete. Só organiza a lista: a leitura não depende disto. */
const SYSTEMS = Object.freeze(['Domínio', 'Questor', 'Alterdata', 'Contmatic', 'Prosoft', 'SCI', 'Fortes', 'Mastermaq', 'Sage', 'Cordilheira', 'WK Radar', 'Nasajon', 'Netspeed', 'Makro', 'Outro']);

/** Campos do cadastro, com o que já existe no lugar do que não veio. */
async function companyValues(user, body, current = {}, loadGroup = async () => {}) {
    const name = text(body.name, 150) || current.name;
    if (!name) throw new HttpError(400, 'Informe a razão social.');
    const regime = body.tax_regime ?? current.tax_regime ?? 'LUCRO_REAL';
    if (!REGIMES[regime]) throw new HttpError(400, 'Regime tributário inválido.');
    const groupId = body.group_id === undefined ? current.group_id ?? null : idOrNull(body.group_id);
    if (groupId && String(groupId) !== String(current.group_id)) await loadGroup(user, groupId);
    const system = body.accounting_system === undefined ? current.accounting_system ?? null : text(body.accounting_system, 40) || null;
    if (system && system !== current.accounting_system && !SYSTEMS.includes(system)) throw new HttpError(400, 'Escolha um sistema contábil da lista.');
    return {
        name,
        trade_name: text(body.trade_name === undefined ? current.trade_name : body.trade_name, 150) || null,
        tax_id: text(body.tax_id === undefined ? current.tax_id : body.tax_id, 30) || null,
        tax_regime: regime, group_id: groupId, accounting_system: system,
    };
}

/** O CNPJ só não se repete entre as empresas do mesmo dono: outro escritório pode atender a mesma empresa. */
async function assertNewCnpj(conn, { tax_id, office_id, owner_id }, ownId = 0) {
    if (!cnpjKey(tax_id)) return;
    const [rows] = await conn.query(
        `SELECT id, tax_id FROM companies WHERE id <> ? AND tax_id IS NOT NULL AND ${office_id ? 'office_id = ?' : 'office_id IS NULL AND owner_id <=> ?'}`,
        [ownId, office_id || owner_id || null],
    );
    if (rows.some((c) => cnpjKey(c.tax_id) === cnpjKey(tax_id))) throw new HttpError(409, 'Já existe uma empresa com este CNPJ.');
}

/** Quantas empresas ainda cabem. Dentro de uma transação, `lock` impede que dois cadastros ao mesmo tempo passem do limite. */
async function roomFor(conn, user, officeId, { lock = false } = {}) {
    const staff = isStaff(user);
    const wait = lock ? ' FOR UPDATE' : '';
    const [[payer]] = officeId
        ? await conn.query(`SELECT max_companies FROM offices WHERE id = ?${wait}`, [officeId])
        : await conn.query(`SELECT max_companies, company_id FROM users WHERE id = ?${wait}`, [user.id]);
    if (!payer) throw new HttpError(400, 'Escritório não encontrado.');
    if (!staff && payer.company_id) {
        const [[linked]] = await conn.query('SELECT office_id FROM companies WHERE id = ?', [payer.company_id]);
        if (linked?.office_id) throw new HttpError(403, 'Quem cadastra empresas é a contabilidade.');
    }
    if (isAdmin(user)) return { max: Infinity, free: Infinity };
    const [[{ total }]] = officeId
        ? await conn.query('SELECT COUNT(*) AS total FROM companies WHERE office_id = ?', [officeId])
        : await conn.query('SELECT COUNT(*) AS total FROM companies WHERE owner_id = ? AND office_id IS NULL', [user.id]);
    const max = Number(payer.max_companies ?? 1);
    return { max, free: Math.max(0, max - Number(total)), message: `${officeId ? 'O escritório pode ter' : 'Seu acesso permite'} ${max} empresa(s). Fale com o Razão Clara para aumentar.` };
}

/** Cria a empresa dentro da transação de quem chamou. */
async function createCompany(conn, user, values) {
    const room = await roomFor(conn, user, values.office_id, { lock: true });
    if (room.free < 1) throw new HttpError(403, room.message);
    await assertNewCnpj(conn, values);
    const [r] = await conn.query('INSERT INTO companies SET ?', [values]);
    return r.insertId;
}

module.exports = { REGIMES, SYSTEMS, companyValues, assertNewCnpj, roomFor, createCompany };
