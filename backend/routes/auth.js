'use strict';

/** Entrada, sessão e troca de senha; administração de usuários. */

const express = require('express');
const { HttpError, route, text, idOrNull } = require('../lib/http');
const passwords = require('../services/security/passwords');
const { createLoginGuard } = require('../services/security/loginGuard');
const { createLinks } = require('../services/security/links');
const { placeOf } = require('../services/security/access');

const ROLES = new Set(['SUPER_ADMIN', 'ADMIN', 'MANAGER', 'CLIENT']);
/** A mesma pessoa, escrita do mesmo jeito: sem espaço nas pontas e em minúsculas. */
const sameEmail = (v) => text(v, 255).normalize('NFC').toLowerCase();
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function createPublicAuthRouter({ pool, auth, logAction }) {
    const router = express.Router();
    const guard = createLoginGuard();
    // Comparar com um hash qualquer quando o e-mail não existe: a resposta leva o mesmo tempo.
    const decoy = passwords.hash('conta-inexistente');

    router.post('/auth/login', route(async (req, res) => {
        const email = sameEmail(req.body?.email);
        const wait = guard.enter(email, req.ip);
        if (wait > 0) throw new HttpError(429, `Muitas tentativas seguidas. Espere ${wait} min e tente de novo.`);

        let user;
        let ok;
        try {
            const [rows] = await pool.execute('SELECT * FROM users WHERE email = ?', [email]);
            // O banco ignora acentos ("ádmin" acha "admin"): cada variação teria a própria conta de tentativas.
            user = rows.find((r) => sameEmail(r.email) === email);
            ok = await passwords.verify(req.body?.password, user?.password_hash ?? await decoy);
        } catch (e) { guard.undo(email, req.ip); throw e; }
        if (!user || !ok) throw new HttpError(401, 'E-mail ou senha incorretos.');
        guard.success(email, req.ip);
        if (Number(user.is_active) === 0) throw new HttpError(403, 'Este acesso está desativado. Fale com o administrador.');
        if (!await auth.officeOpen(user)) throw new HttpError(403, 'O acesso do escritório de contabilidade está suspenso.');
        await logAction(user, 'LOGIN', 'Entrou no sistema.', placeOf(user));
        res.json({ user: auth.publicUser(user), token: auth.sign(user) });
    }));

    // ------------------------------------------------------------------ link de convite ou de senha nova
    // O código vem no corpo, nunca no endereço: endereços ficam guardados em registros de servidor.
    const links = createLinks(pool);

    router.post('/auth/link', route(async (req, res) => {
        const row = await links.read(req.body?.token);
        res.json({ nome: row.full_name, email: row.email, tipo: row.purpose });
    }));

    router.post('/auth/link/senha', route(async (req, res) => {
        const user = await links.use(req.body?.token, req.body?.password);
        await logAction(user, 'SENHA_ALTERADA', user.purpose === 'CONVITE' ? 'Criou a senha pelo convite.' : 'Criou uma senha nova pelo link.', placeOf(user));
        if (!await auth.officeOpen(user)) throw new HttpError(403, 'Senha criada, mas o acesso do escritório de contabilidade está suspenso.');
        await logAction(user, 'LOGIN', 'Entrou no sistema.', placeOf(user));
        res.json({ user: auth.publicUser(user), token: auth.sign(user) });
    }));

    return router;
}

function createAuthRouter({ pool, auth, access, logAction }) {
    const router = express.Router();
    const links = createLinks(pool);

    router.get('/auth/me', (req, res) => res.json(req.user));

    router.post('/auth/change-password', route(async (req, res) => {
        if (req.user.impersonated_by) throw new HttpError(403, 'Saia do acesso a esta conta antes de trocar a senha.');
        const [[user]] = await pool.execute('SELECT * FROM users WHERE id = ?', [req.user.id]);
        if (!await passwords.verify(req.body.current, user.password_hash)) throw new HttpError(400, 'A senha atual não confere.');
        passwords.assertStrong(req.body.next);
        user.password_hash = await passwords.hash(req.body.next);
        await links.revoke(user.id);
        await pool.execute('UPDATE users SET password_hash = ? WHERE id = ?', [user.password_hash, user.id]);
        await logAction(req.user, 'SENHA_ALTERADA', 'Trocou a própria senha.', placeOf(req.user));
        // Os outros logins desta conta caem; este continua com um token novo.
        res.json({ success: true, token: auth.sign(user) });
    }));

    // ------------------------------------------------------------------ usuários (administrador)
    const admin = (handler) => route(async (req, res) => { access.assertAdmin(req.user); await handler(req, res); });

    const loadUser = async (id) => {
        const [rows] = await pool.execute('SELECT * FROM users WHERE id = ?', [Number(id) || 0]);
        if (rows.length === 0) throw new HttpError(404, 'Usuário não encontrado.');
        return rows[0];
    };

    const assertNotLastAdmin = async (user) => {
        if (user.role !== 'SUPER_ADMIN') return;
        const [[{ total }]] = await pool.execute("SELECT COUNT(*) AS total FROM users WHERE role = 'SUPER_ADMIN' AND is_active <> 0 AND id <> ?", [user.id]);
        if (total === 0) throw new HttpError(409, 'Este é o único administrador do sistema. Crie outro antes.');
    };

    const readRole = (v, fallback) => {
        const role = v ?? fallback;
        if (!ROLES.has(role)) throw new HttpError(400, 'Tipo de acesso inválido.');
        return role;
    };
    const readLimit = (v, fallback = 1) => {
        const n = v === undefined || v === '' ? Number(fallback) : Number(v);
        if (!Number.isInteger(n) || n < 0 || n > 9999) throw new HttpError(400, 'Limite de empresas inválido.');
        return n;
    };

    router.get('/admin/users', admin(async (req, res) => {
        const [rows] = await pool.execute(
            `SELECT u.id, u.full_name, u.email, u.role, u.max_companies, u.company_id, u.office_id, o.name AS office_name, u.is_active, u.created_at,
                    (SELECT COUNT(*) FROM companies c WHERE c.owner_id = u.id AND c.office_id IS NULL) AS companies_used,
                    (SELECT MAX(a.timestamp) FROM audit_logs a WHERE a.user_id = u.id AND a.action = 'LOGIN') AS last_login
             FROM users u LEFT JOIN offices o ON o.id = u.office_id ORDER BY u.created_at DESC`,
        );
        res.json(rows);
    }));

    router.post('/admin/users', admin(async (req, res) => {
        const name = text(req.body.full_name, 150);
        const email = sameEmail(text(req.body.email, 150));
        if (!name) throw new HttpError(400, 'Informe o nome da pessoa.');
        if (!EMAIL.test(email)) throw new HttpError(400, 'E-mail inválido.');
        // Sem senha, a pessoa cria a dela pelo link do convite.
        if (req.body.password) passwords.assertStrong(req.body.password);
        const [exists] = await pool.execute('SELECT id FROM users WHERE email = ?', [email]);
        if (exists.length > 0) throw new HttpError(409, 'Já existe um usuário com este e-mail.');
        const companyId = idOrNull(req.body.company_id);
        if (companyId) await access.assertCompany(req.user, companyId);
        const [r] = await pool.execute(
            'INSERT INTO users (full_name, email, password_hash, role, max_companies, company_id, is_active) VALUES (?, ?, ?, ?, ?, ?, 1)',
            [name, email, req.body.password ? await passwords.hash(req.body.password) : await links.unusablePassword(), readRole(req.body.role, 'ADMIN'), readLimit(req.body.max_companies), companyId],
        );
        const link = req.body.password ? null : await links.create(r.insertId, 'CONVITE', req.user.id);
        await logAction(req.user, 'USUARIO_CRIADO', `Usuário ${name} criado.`);
        res.json({ success: true, id: r.insertId, link });
    }));

    router.put('/admin/users/:id', admin(async (req, res) => {
        const user = await loadUser(req.params.id);
        const role = readRole(req.body.role, user.role);
        const active = req.body.is_active === undefined ? Number(user.is_active) !== 0 : Boolean(req.body.is_active);
        if (role !== 'SUPER_ADMIN' || !active) await assertNotLastAdmin(user);
        if (!active && String(user.id) === String(req.user.id)) throw new HttpError(409, 'Você não pode desativar o próprio acesso.');
        const companyId = req.body.company_id === undefined ? user.company_id : idOrNull(req.body.company_id);
        if (companyId) await access.assertCompany(req.user, companyId);
        if (user.office_id && !['ADMIN', 'MANAGER'].includes(role)) throw new HttpError(400, 'Quem é da equipe de um escritório só pode ser administrador ou equipe dele.');
        let hash = user.password_hash;
        if (req.body.password) { passwords.assertStrong(req.body.password); hash = await passwords.hash(req.body.password); }
        if (req.body.password || !active) await links.revoke(user.id);
        await pool.execute(
            'UPDATE users SET full_name = ?, role = ?, max_companies = ?, company_id = ?, is_active = ?, password_hash = ? WHERE id = ?',
            [text(req.body.full_name, 150) || user.full_name, role, readLimit(req.body.max_companies, user.max_companies ?? 1), companyId, active ? 1 : 0, hash, user.id],
        );
        await logAction(req.user, 'USUARIO_ALTERADO', `Usuário ${user.full_name} alterado${req.body.password ? ' (senha trocada)' : ''}.`);
        res.json({ success: true });
    }));

    router.delete('/admin/users/:id', admin(async (req, res) => {
        const user = await loadUser(req.params.id);
        if (String(user.id) === String(req.user.id)) throw new HttpError(409, 'Você não pode excluir o próprio acesso.');
        await assertNotLastAdmin(user);
        // As empresas da pessoa não somem: passam para o administrador que excluiu.
        const [moved] = await pool.execute('UPDATE companies SET owner_id = ? WHERE owner_id = ?', [req.user.id, user.id]);
        await pool.execute('UPDATE company_groups SET owner_id = ? WHERE owner_id = ?', [req.user.id, user.id]);
        await links.revoke(user.id);
        await pool.execute('DELETE FROM users WHERE id = ?', [user.id]);
        await logAction(req.user, 'USUARIO_EXCLUIDO', `Usuário ${user.full_name} excluído; ${moved.affectedRows} empresa(s) transferida(s).`);
        res.json({ success: true, empresas_transferidas: moved.affectedRows });
    }));

    router.post('/admin/users/:id/link', admin(async (req, res) => {
        const user = await loadUser(req.params.id);
        if (Number(user.is_active) === 0) throw new HttpError(409, 'Este acesso está desativado. Ative antes de gerar o link.');
        const link = await links.create(user.id, 'SENHA', req.user.id);
        await logAction(req.user, 'LINK_DE_SENHA', `Gerou um link de senha nova para ${user.full_name}.`);
        res.json(link);
    }));

    router.post('/admin/impersonate', admin(async (req, res) => {
        if (req.user.impersonated_by) throw new HttpError(403, 'Saia do acesso a esta conta antes de entrar em outra.');
        const target = await loadUser(req.body.targetUserId);
        if (Number(target.is_active) === 0) throw new HttpError(409, 'Este acesso está desativado.');
        if (!await auth.officeOpen(target)) throw new HttpError(409, 'O escritório desta pessoa está suspenso.');
        await logAction(req.user, 'ACESSO_COMO', `Entrou na conta de ${target.full_name}.`);
        res.json({ user: auth.publicUser(target), token: auth.sign(target, { expiresIn: '4h', admin: await loadUser(req.user.id) }) });
    }));

    return router;
}

module.exports = { createPublicAuthRouter, createAuthRouter };
