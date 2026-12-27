'use strict';

/**
 * Escritório de contabilidade: a equipe, os acessos dos clientes e a lista de
 * clientes com a situação de cada mês. O cadastro dos escritórios em si é de
 * quem vende o sistema (SUPER_ADMIN).
 */

const express = require('express');
const { HttpError, route, text, idOrNull, monthKey } = require('../lib/http');
const { isAdmin, isStaff, forScreen } = require('../services/security/access');
const { createLinks } = require('../services/security/links');
const { createMonths } = require('../services/finance/months');
const { entryTotals, sumTotals } = require('../services/finance/totals');
const { todayKey } = require('../lib/dates');

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
/** Os tipos de acesso que o escritório entende, e o que cada um é no banco. */
const KINDS = Object.freeze({
    ADMIN: { role: 'ADMIN', team: true, label: 'administrador do escritório' },
    EQUIPE: { role: 'MANAGER', team: true, label: 'equipe' },
    CLIENTE: { role: 'CLIENT', team: false, label: 'cliente, só consulta' },
    CLIENTE_EDITA: { role: 'MANAGER', team: false, label: 'cliente, com cadastros' },
});
const kindOf = (u) => Object.keys(KINDS).find((k) => KINDS[k].role === u.role && KINDS[k].team === Boolean(u.office_id)) ?? null;
const same = (a, b) => String(a ?? '') === String(b ?? '');

module.exports = function createOfficeRouter({ pool, access, logAction }) {
    const router = express.Router();
    const links = createLinks(pool);
    const months = createMonths(pool);

    const loadOffice = async (id) => {
        const [rows] = await pool.execute('SELECT * FROM offices WHERE id = ?', [Number(id) || 0]);
        if (rows.length === 0) throw new HttpError(404, 'Escritório não encontrado.');
        return rows[0];
    };

    /** O escritório do pedido: o da pessoa ou, para quem vende o sistema, o que ela escolheu. */
    const officeOf = (req) => {
        if (isStaff(req.user)) return loadOffice(req.user.office_id);
        if (isAdmin(req.user)) return loadOffice(req.query.officeId ?? req.body?.officeId);
        throw new HttpError(403, 'Esta área é do escritório de contabilidade.');
    };
    const managerOf = async (req) => {
        if (isStaff(req.user) && req.user.role !== 'ADMIN') throw new HttpError(403, 'Só o administrador do escritório cuida da equipe e dos acessos.');
        return officeOf(req);
    };

    const flag = (v, fallback) => (v === undefined ? Number(fallback) : v ? 1 : 0);
    const forOffice = async (o) => {
        const [[{ total }]] = await pool.execute('SELECT COUNT(*) AS total FROM companies WHERE office_id = ?', [o.id]);
        return {
            id: o.id, name: o.name, tax_id: o.tax_id, max_companies: o.max_companies, companies_used: Number(total), is_active: Number(o.is_active) !== 0,
            extras: { precos: Number(o.extra_precos) === 1, caixa: Number(o.extra_caixa) === 1 }, created_at: o.created_at,
        };
    };

    router.get('/office', route(async (req, res) => res.json(await forOffice(await officeOf(req)))));

    router.put('/office', route(async (req, res) => {
        const office = await managerOf(req);
        const name = text(req.body.name, 150) || office.name;
        await pool.execute('UPDATE offices SET name = ?, tax_id = ? WHERE id = ?', [name, text(req.body.tax_id === undefined ? office.tax_id : req.body.tax_id, 30) || null, office.id]);
        await logAction(req.user, 'ESCRITORIO_ALTERADO', `Dados do escritório ${name} alterados.`, { officeId: office.id });
        res.json({ success: true });
    }));

    // ------------------------------------------------------------------ equipe e acessos de clientes
    const PEOPLE = `SELECT u.id, u.full_name, u.email, u.role, u.office_id, u.company_id, u.is_active, u.created_at,
            COALESCE(c.trade_name, c.name) AS company_name,
            (SELECT MAX(a.timestamp) FROM audit_logs a WHERE a.user_id = u.id AND a.action = 'LOGIN') AS last_login,
            EXISTS (SELECT 1 FROM access_links l WHERE l.user_id = u.id AND l.purpose = 'CONVITE' AND l.used_at IS NULL AND l.expires_at > NOW()) AS invited
        FROM users u LEFT JOIN companies c ON c.id = u.company_id
        WHERE u.role IN ('ADMIN', 'MANAGER', 'CLIENT') AND (u.office_id = ? OR (u.office_id IS NULL AND u.role IN ('CLIENT', 'MANAGER') AND c.office_id = ?))`;

    /** A pessoa, se for deste escritório. Quem também cuida de empresa de fora não é do escritório para mexer. */
    const loadPerson = async (office, id) => {
        const [rows] = await pool.execute(`${PEOPLE} AND u.id = ?`, [office.id, office.id, Number(id) || 0]);
        if (rows.length === 0) throw new HttpError(404, 'Pessoa não encontrada neste escritório.');
        const [[{ total }]] = await pool.execute('SELECT COUNT(*) AS total FROM companies WHERE owner_id = ? AND NOT (office_id <=> ?)', [rows[0].id, office.id]);
        if (total > 0) throw new HttpError(403, `${rows[0].full_name} também cuida de empresas fora do escritório. Fale com o Razão Clara para mudar este acesso.`);
        return rows[0];
    };

    const readKind = (v) => {
        if (!Object.hasOwn(KINDS, v ?? '')) throw new HttpError(400, 'Escolha o tipo de acesso.');
        return KINDS[v];
    };
    /** Cliente precisa de uma empresa do escritório; a equipe vê todas. */
    const readCompany = async (office, kind, id) => {
        if (kind.team) return null;
        const [rows] = await pool.execute('SELECT id FROM companies WHERE id = ? AND office_id = ?', [idOrNull(id), office.id]);
        if (rows.length === 0) throw new HttpError(400, 'Escolha a empresa que este cliente vai ver.');
        return rows[0].id;
    };
    const assertNotLastAdmin = async (office, person) => {
        if (kindOf(person) !== 'ADMIN') return;
        const [[{ total }]] = await pool.execute("SELECT COUNT(*) AS total FROM users WHERE office_id = ? AND role = 'ADMIN' AND is_active <> 0 AND id <> ?", [office.id, person.id]);
        if (total === 0) throw new HttpError(409, 'Este é o único administrador do escritório. Escolha outro antes.');
    };
    const createPerson = async (req, office, { name, email, kind, companyId }) => {
        if (!name) throw new HttpError(400, 'Informe o nome da pessoa.');
        if (!EMAIL.test(email)) throw new HttpError(400, 'E-mail inválido.');
        const [exists] = await pool.execute('SELECT id FROM users WHERE email = ?', [email]);
        if (exists.length > 0) throw new HttpError(409, 'Este e-mail já tem um acesso. Use outro.');
        const [r] = await pool.execute(
            'INSERT INTO users (full_name, email, password_hash, role, max_companies, company_id, office_id, is_active) VALUES (?, ?, ?, ?, 0, ?, ?, 1)',
            [name, email, await links.unusablePassword(), kind.role, companyId, kind.team ? office.id : null],
        );
        return { id: r.insertId, link: await links.create(r.insertId, 'CONVITE', req.user.id) };
    };
    const emailOf = (v) => text(v, 150).normalize('NFC').toLowerCase();

    router.get('/office/people', route(async (req, res) => {
        const office = await managerOf(req);
        const [rows] = await pool.execute(`${PEOPLE} ORDER BY u.office_id IS NULL, u.full_name`, [office.id, office.id]);
        res.json(rows.map((u) => ({ ...u, role: undefined, office_id: undefined, tipo: kindOf(u), is_active: Number(u.is_active) !== 0, invited: Boolean(u.invited) })));
    }));

    router.post('/office/people', route(async (req, res) => {
        const office = await managerOf(req);
        const kind = readKind(req.body.tipo);
        const companyId = await readCompany(office, kind, req.body.company_id);
        const person = await createPerson(req, office, { name: text(req.body.full_name, 150), email: emailOf(req.body.email), kind, companyId });
        await logAction(req.user, 'ACESSO_CRIADO', `Acesso de ${text(req.body.full_name, 150)} criado (${kind.label}).`, { officeId: office.id });
        res.json(person);
    }));

    router.put('/office/people/:id', route(async (req, res) => {
        const office = await managerOf(req);
        const person = await loadPerson(office, req.params.id);
        const kindId = req.body.tipo ?? kindOf(person);
        const kind = readKind(kindId);
        const active = req.body.is_active === undefined ? Number(person.is_active) !== 0 : Boolean(req.body.is_active);
        if (same(person.id, req.user.id) && (!active || kindId !== 'ADMIN')) throw new HttpError(409, 'Você não pode tirar o próprio acesso de administrador.');
        if (kindId !== 'ADMIN' || !active) await assertNotLastAdmin(office, person);
        const companyId = await readCompany(office, kind, req.body.company_id === undefined ? person.company_id : req.body.company_id);
        if (!active) await links.revoke(person.id);
        await pool.execute('UPDATE users SET full_name = ?, role = ?, company_id = ?, office_id = ?, is_active = ? WHERE id = ?',
            [text(req.body.full_name, 150) || person.full_name, kind.role, companyId, kind.team ? office.id : null, active ? 1 : 0, person.id]);
        await logAction(req.user, 'ACESSO_ALTERADO', `Acesso de ${person.full_name} alterado (${kind.label}${active ? '' : ', desativado'}).`, { officeId: office.id });
        res.json({ success: true });
    }));

    router.post('/office/people/:id/link', route(async (req, res) => {
        const office = await managerOf(req);
        const person = await loadPerson(office, req.params.id);
        if (Number(person.is_active) === 0) throw new HttpError(409, 'Este acesso está desativado. Ative antes de gerar o link.');
        const link = await links.create(person.id, person.last_login ? 'SENHA' : 'CONVITE', req.user.id);
        await logAction(req.user, 'LINK_DE_SENHA', `Gerou um link de acesso para ${person.full_name}.`, { officeId: office.id });
        res.json(link);
    }));

    router.delete('/office/people/:id', route(async (req, res) => {
        const office = await managerOf(req);
        const person = await loadPerson(office, req.params.id);
        if (same(person.id, req.user.id)) throw new HttpError(409, 'Você não pode excluir o próprio acesso.');
        await assertNotLastAdmin(office, person);
        // As empresas são do escritório: quem cadastrou sai, elas ficam.
        await pool.execute('UPDATE companies SET owner_id = NULL WHERE owner_id = ? AND office_id = ?', [person.id, office.id]);
        await links.revoke(person.id);
        await pool.execute('DELETE FROM users WHERE id = ?', [person.id]);
        await logAction(req.user, 'ACESSO_EXCLUIDO', `Acesso de ${person.full_name} excluído.`, { officeId: office.id });
        res.json({ success: true });
    }));

    // ------------------------------------------------------------------ lista de clientes
    /**
     * Cada empresa com o mês escolhido, os 12 meses do ano dele, os pedidos abertos e
     * o que falta conferir. Serve ao escritório e a quem cuida de várias empresas.
     */
    router.get('/clients', route(async (req, res) => {
        const today = todayKey().slice(0, 7);
        const month = req.query.month ? monthKey(req.query.month) : null;
        const companies = await access.visibleCompanies(req.user);
        const ids = companies.map((c) => c.id);
        const [entries, [requests], [drafts], [people]] = ids.length === 0 ? [[], [[]], [[]], [[]]] : await Promise.all([
            months.entries(ids),
            pool.query('SELECT company_id, month, note, requested_name, created_at FROM month_requests WHERE company_id IN (?) AND open_month IS NOT NULL ORDER BY month', [ids]),
            pool.query('SELECT company_id, month, pending FROM import_drafts WHERE company_id IN (?)', [ids]),
            pool.query("SELECT company_id, COUNT(*) AS total FROM users WHERE company_id IN (?) AND office_id IS NULL AND role IN ('CLIENT', 'MANAGER') AND is_active <> 0 GROUP BY company_id", [ids]),
        ]);
        const key = (e) => String(e.period_start).slice(0, 7);
        // Sem mês escolhido: o anterior, que é o que a contabilidade está fechando.
        const [y, m] = today.split('-').map(Number);
        const mes = month ?? (m === 1 ? `${y - 1}-12` : `${y}-${String(m - 1).padStart(2, '0')}`);
        const year = mes.slice(0, 4);
        const group = (rows) => rows.reduce((map, r) => map.set(String(r.company_id), [...(map.get(String(r.company_id)) ?? []), r]), new Map());
        const [byEntry, byRequest, byDraft, byPeople] = [entries, requests, drafts, people].map(group);

        const empresas = companies.map((c) => {
            const own = byEntry.get(String(c.id)) ?? [];
            const first = own.map(key).sort()[0] ?? null;
            const known = new Map(own.map((e) => [key(e), e]));
            const wanted = byRequest.get(String(c.id)) ?? [];
            const waiting = byDraft.get(String(c.id)) ?? [];
            const inYear = own.filter((e) => key(e).startsWith(year)).map(entryTotals);
            const current = known.get(mes);
            const short = (t) => ({ receita_liquida: t.receita_liquida, lucro_liquido: t.lucro_liquido, margem_liquida: t.margem_liquida });
            return {
                ...forScreen(req.user, c),
                meses: Array.from({ length: 12 }, (_, i) => {
                    const k = `${year}-${String(i + 1).padStart(2, '0')}`;
                    const e = known.get(k);
                    const state = e ? (e.origem === 'contas' ? 'contas' : 'pronto') : k >= today ? 'futuro' : first && k > first ? 'falta' : 'vazio';
                    return { mes: k, estado: state, lucro: e ? entryTotals(e).lucro_liquido : null };
                }),
                no_mes: current ? { ...short(entryTotals(current)), origem: current.origem } : null,
                no_ano: inYear.length > 0 ? { ...short(sumTotals(inYear)), meses: inYear.length } : null,
                pedidos: wanted.map((r) => ({ mes: String(r.month).slice(0, 7), nota: r.note, por: r.requested_name, desde: r.created_at })),
                conferir: waiting.length > 0 ? waiting.map((d) => ({ mes: d.month ? String(d.month).slice(0, 7) : null, contas: Number(d.pending) })) : null,
                acessos: Number((byPeople.get(String(c.id)) ?? [])[0]?.total ?? 0),
            };
        });
        res.json({ mes, ano: Number(year), hoje: today, empresas });
    }));

    // ------------------------------------------------------------------ escritórios (quem vende o sistema)
    const seller = (handler) => route(async (req, res) => { access.assertAdmin(req.user); await handler(req, res); });
    const readMax = (v, fallback) => {
        const n = v === undefined || v === '' ? Number(fallback) : Number(v);
        if (!Number.isInteger(n) || n < 1 || n > 9999) throw new HttpError(400, 'Limite de empresas inválido.');
        return n;
    };

    router.get('/admin/offices', seller(async (req, res) => {
        const [rows] = await pool.query(
            `SELECT o.*, (SELECT COUNT(*) FROM users u WHERE u.office_id = o.id AND u.is_active <> 0) AS team,
                    (SELECT COUNT(*) FROM users u JOIN companies c ON c.id = u.company_id WHERE c.office_id = o.id AND u.office_id IS NULL AND u.is_active <> 0) AS client_logins,
                    (SELECT MAX(a.timestamp) FROM audit_logs a JOIN users u ON u.id = a.user_id WHERE u.office_id = o.id AND a.action = 'LOGIN') AS last_login
             FROM offices o ORDER BY o.name`,
        );
        res.json(await Promise.all(rows.map(async (o) => ({ ...await forOffice(o), team: Number(o.team), client_logins: Number(o.client_logins), last_login: o.last_login }))));
    }));

    router.post('/admin/offices', seller(async (req, res) => {
        const name = text(req.body.name, 150);
        if (!name) throw new HttpError(400, 'Informe o nome do escritório.');
        const admin = { name: text(req.body.admin_name, 150), email: emailOf(req.body.admin_email), kind: KINDS.ADMIN, companyId: null };
        // Confere a pessoa antes de criar o escritório, para não deixar um sem ninguém.
        if (!admin.name || !EMAIL.test(admin.email)) throw new HttpError(400, 'Informe o nome e o e-mail de quem vai administrar o escritório.');
        const [exists] = await pool.execute('SELECT id FROM users WHERE email = ?', [admin.email]);
        if (exists.length > 0) throw new HttpError(409, 'Este e-mail já tem um acesso. Use outro.');
        const [r] = await pool.execute('INSERT INTO offices (name, tax_id, max_companies, extra_precos, extra_caixa) VALUES (?, ?, ?, ?, ?)',
            [name, text(req.body.tax_id, 30) || null, readMax(req.body.max_companies, 10), flag(req.body.extras?.precos, 1), flag(req.body.extras?.caixa, 1)]);
        const person = await createPerson(req, { id: r.insertId }, admin);
        await logAction(req.user, 'ESCRITORIO_CRIADO', `Escritório ${name} criado, com ${admin.name} de administrador.`);
        res.json({ id: r.insertId, link: person.link });
    }));

    router.put('/admin/offices/:id', seller(async (req, res) => {
        const o = await loadOffice(req.params.id);
        const active = flag(req.body.is_active, o.is_active);
        await pool.execute('UPDATE offices SET name = ?, tax_id = ?, max_companies = ?, extra_precos = ?, extra_caixa = ?, is_active = ? WHERE id = ?', [
            text(req.body.name, 150) || o.name, text(req.body.tax_id === undefined ? o.tax_id : req.body.tax_id, 30) || null, readMax(req.body.max_companies, o.max_companies),
            flag(req.body.extras?.precos, o.extra_precos), flag(req.body.extras?.caixa, o.extra_caixa), active, o.id,
        ]);
        await logAction(req.user, 'ESCRITORIO_ALTERADO', `Escritório ${o.name} alterado${active === Number(o.is_active) ? '' : active ? ' (reativado)' : ' (suspenso)'}.`);
        res.json({ success: true });
    }));

    router.delete('/admin/offices/:id', seller(async (req, res) => {
        const o = await loadOffice(req.params.id);
        const { companies_used: used } = await forOffice(o);
        if (used > 0) throw new HttpError(409, `O escritório tem ${used} empresa(s). Exclua ou mova as empresas antes, ou só suspenda o acesso.`);
        await pool.execute('DELETE l FROM access_links l JOIN users u ON u.id = l.user_id WHERE u.office_id = ?', [o.id]);
        await pool.execute('DELETE FROM import_drafts WHERE office_id = ?', [o.id]);
        await pool.execute('DELETE FROM company_groups WHERE office_id = ?', [o.id]);
        await pool.execute('DELETE FROM users WHERE office_id = ?', [o.id]);
        await pool.execute('DELETE FROM offices WHERE id = ?', [o.id]);
        await logAction(req.user, 'ESCRITORIO_EXCLUIDO', `Escritório ${o.name} excluído, com os acessos da equipe.`);
        res.json({ success: true });
    }));

    return router;
};
