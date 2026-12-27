'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const passwords = require('../services/security/passwords');
const { createLoginGuard } = require('../services/security/loginGuard');
const { canAccess } = require('../services/security/access');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { blockReadOnly, createAuth } = require('../middleware/auth');
const { seedFirstAdmin } = require('../services/schema');
const { createApp } = require('../server');

/** A consulta de "de quem é esta empresa" (services/security/access.js). */
const COMPANY_QUERY = /FROM companies c LEFT JOIN offices o ON o\.id = c\.office_id\s+WHERE c\.id IN/;

test('senha: só o hash é aceito; texto puro no banco não autentica', async () => {
    const hash = await passwords.hash('segredo-123');
    assert.ok(passwords.isHashed(hash));
    assert.equal(await passwords.verify('segredo-123', hash), true);
    assert.equal(await passwords.verify('outra', hash), false);
    assert.equal(await passwords.verify('segredo-123', 'segredo-123'), false);
    assert.equal(await passwords.verify('', hash), false);
    assert.equal(await passwords.verify(hash, hash), false, 'o próprio hash não serve de senha');
    assert.throws(() => passwords.assertStrong('1234567'));
});

test('senhas antigas em texto puro viram hash e continuam valendo', async () => {
    const users = [{ id: 1, password_hash: 'antiga99' }, { id: 2, password_hash: await passwords.hash('nova-senha') }];
    const conn = {
        execute: async (sql, params) => {
            if (sql.startsWith('SELECT')) return [users.map((u) => ({ ...u }))];
            const u = users.find((x) => x.id === params[1] && x.password_hash === params[2]);
            u.password_hash = params[0];
            return [{ affectedRows: 1 }];
        },
    };
    const before = users[1].password_hash;
    assert.equal(await passwords.protectLegacy(conn), 1);
    assert.equal(await passwords.verify('antiga99', users[0].password_hash), true);
    assert.equal(users[1].password_hash, before, 'quem já tinha hash não muda');
    assert.equal(await passwords.protectLegacy(conn), 0, 'rodar de novo não faz nada');
});

test('tentativas de login: bloqueia depois do limite e libera com o tempo', () => {
    let now = 0;
    const guard = createLoginGuard({ max: 3, windowMs: 60000, now: () => now });
    for (let i = 0; i < 3; i++) assert.equal(guard.enter('a', '1'), 0);
    assert.equal(guard.enter('a', '1'), 1);
    assert.equal(guard.enter('b', '1'), 0, 'outra pessoa não é afetada');
    now = 60001;
    assert.equal(guard.enter('a', '1'), 0);
});

test('tentativas de login: acertar zera, falha do servidor não conta', () => {
    const guard = createLoginGuard({ max: 3, maxPerAddress: 4 });
    for (let i = 0; i < 20; i++) { assert.equal(guard.enter('a', '1'), 0); guard.success('a', '1'); }
    for (let i = 0; i < 20; i++) { assert.equal(guard.enter('a', '1'), 0); guard.undo('a', '1'); }
});

test('tentativas de login: um endereço não testa a mesma senha em muitas contas', () => {
    const guard = createLoginGuard({ max: 3, maxPerAddress: 10 });
    const passed = Array.from({ length: 30 }, (_, i) => guard.enter(`conta${i}`, '1')).filter((w) => w === 0).length;
    assert.equal(passed, 10);
    assert.equal(guard.enter('conta1', '2'), 0, 'outro endereço continua entrando');
});

test('tentativas de login: encher a memória não solta quem está bloqueado', () => {
    const guard = createLoginGuard({ max: 3, maxKeys: 50 });
    for (let i = 0; i < 4; i++) guard.enter('alvo', '1');
    for (let i = 0; i < 500; i++) guard.enter(`x${i}`, `ip${i}`);
    assert.ok(guard.enter('alvo', '1') > 0);
});

test('login: várias tentativas ao mesmo tempo e variações do e-mail não passam do limite', async (t) => {
    const user = { id: 5, full_name: 'Fulano', email: 'admin@x.test', role: 'ADMIN', is_active: 1, password_hash: await passwords.hash('senha-de-teste') };
    // Como o banco de verdade: acha "admin" também para "ádmin".
    const plain = (v) => String(v).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
    const answer = async (sql, args) => (/FROM users WHERE email = \?/.test(sql) ? [plain(args[0]) === user.email ? [user] : []] : [{}]);
    const pool = { query: answer, execute: answer };
    const server = createApp({ pool, secret: 'chave-de-teste-com-mais-de-32-letras' }).listen(0);
    t.after(() => server.close());
    const login = async (email, password) => (await fetch(`http://127.0.0.1:${server.address().port}/api/auth/login`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email, password }) })).status;

    assert.equal(await login(' Admin@X.test ', 'senha-de-teste'), 200);
    assert.equal(await login('ádmin@x.test', 'senha-de-teste'), 401, 'a variação não entra nem com a senha certa');
    const statuses = await Promise.all(Array.from({ length: 25 }, () => login('admin@x.test', 'errada')));
    assert.equal(statuses.filter((s) => s === 401).length, 8);
    assert.equal(statuses.filter((s) => s === 429).length, 17);
    assert.equal(await login('admin@x.test', 'senha-de-teste'), 429);
});

test('acesso à empresa: administrador, dono ou vinculado', () => {
    const company = { id: 14, owner_id: 7 };
    assert.equal(canAccess({ id: 1, role: 'SUPER_ADMIN' }, company), true);
    assert.equal(canAccess({ id: 7, role: 'ADMIN' }, company), true);
    assert.equal(canAccess({ id: 9, role: 'CLIENT', company_id: 14 }, company), true);
    assert.equal(canAccess({ id: 9, role: 'ADMIN', company_id: 15 }, company), false);
    assert.equal(canAccess({ id: 9, role: 'ADMIN', company_id: null }, { id: 14, owner_id: null }), false);
    assert.equal(canAccess(undefined, company), false);
});

/**
 * Sobe a API com um banco de mentira em que tudo pertence a OUTRA pessoa e
 * bate em cada rota. Qualquer consulta além de "quem é o usuário" e "de quem é
 * esta empresa/registro" faz o teste falhar: nenhum dado pode sair antes da
 * verificação de acesso.
 */
test('nenhuma rota entrega ou altera dados de empresa alheia', async (t) => {
    const user = { id: 5, full_name: 'Fulano', email: 'f@x.test', role: 'ADMIN', company_id: null, max_companies: 1, is_active: 1, password_hash: await passwords.hash('senha-de-teste') };
    const leaks = [];
    const answer = async (sql) => {
        if (/FROM users WHERE (id|email) = \?/.test(sql)) return [[user]];
        if (COMPANY_QUERY.test(sql)) return [[{ id: 99, owner_id: 2, name: 'Alheia' }]];
        if (/^SELECT \* FROM (partners|monthly_entries|bills|bank_accounts|bank_transfers|fixed_expenses|payroll_expenses|prolabore_expenses|sales_channels|materials|products) WHERE id = \?/.test(sql)) return [[{ id: 1, company_id: 99 }]];
        if (/INTO audit_logs/.test(sql)) return [{}];
        leaks.push(sql.trim().slice(0, 90));
        return [[]];
    };
    const pool = { query: answer, execute: answer, getConnection: async () => { leaks.push('getConnection'); throw new Error('não deveria gravar'); } };
    const server = createApp({ pool, secret: 'chave-de-teste-com-mais-de-32-letras' }).listen(0);
    t.after(() => server.close());
    const base = `http://127.0.0.1:${server.address().port}/api`;
    const call = (method, path, body, token) => fetch(base + path, {
        method,
        headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
        ...(body ? { body: JSON.stringify(body) } : {}),
    });

    const login = await call('POST', '/auth/login', { email: 'f@x.test', password: 'senha-de-teste' });
    assert.equal(login.status, 200);
    const session = await login.json();
    assert.equal(session.user.password_hash, undefined, 'a senha nunca vai para a tela');
    assert.equal((await call('POST', '/auth/login', { email: 'f@x.test', password: 'errada' })).status, 401);
    assert.equal((await call('GET', '/companies')).status, 401, 'sem login não passa');
    assert.equal((await call('GET', '/companies', null, 'token-falso')).status, 401);

    const routes = [
        ['GET', '/overview?companyId=99&year=2026'], ['GET', '/analysis?companyId=99&from=2026-01&to=2026-12'],
        ['GET', '/health?companyId=99&year=2026'], ['GET', '/projections?companyId=99'],
        ['POST', '/overview/dismiss', { companyId: 99, id: 'outras:2026-02:1' }], ['DELETE', '/overview/dismiss?companyId=99&id=x'],
        ['PUT', '/goals', { companyId: 99, year: 2026, amount: 10 }], ['DELETE', '/goals?companyId=99&year=2026'],
        ['GET', '/months?companyId=99&year=2026'], ['GET', '/entries?companyId=99&month=2026-01'],
        ['PUT', '/entries', { companyId: 99, month: '2026-01', values: { revenue_product: 1 } }],
        ['POST', '/entries/clone', { companyId: 99, sourceMonth: '2026-01', targetMonth: '2026-02' }],
        ['DELETE', '/entries?companyId=99&month=2026-01'],
        ['POST', '/imports', { companyId: 99 }], ['GET', '/imports?companyId=99'],
        ['GET', '/sheets?companyId=99'],
        ...['parceiros', 'custos', 'fichas', 'contas'].flatMap((k) => [['GET', `/sheets/${k}/model?companyId=99&filled=1`], ['POST', `/sheets/${k}/read`, { companyId: 99 }], ['POST', `/sheets/${k}/apply`, { companyId: 99 }]]),
        ['GET', '/pricing/estrutura?companyId=99'], ['PUT', '/pricing/estrutura', { companyId: 99, fonte: 'dre' }],
        ['GET', '/requests?companyId=99'], ['POST', '/requests', { companyId: 99, month: '2026-01' }], ['POST', '/requests/cancel', { companyId: 99, month: '2026-01' }],
        ['GET', '/reports/dre/completa?companyId=99&year=2026'],
        ['GET', '/cash?companyId=99'], ['GET', '/statement?companyId=99&month=2026-01'],
        ['GET', '/bills?companyId=99'], ['GET', '/bills/month?companyId=99&month=2026-01'], ['PUT', '/bills/from', { companyId: 99, month: '2026-01' }],
        ['GET', '/bills/from-costs?companyId=99'], ['POST', '/bills/from-costs', { companyId: 99, items: [] }],
        ['POST', '/bills', { companyId: 99, type: 'EXPENSE', description: 'x', amount: 1, due_date: '2026-01-01', category_id: 1 }],
        ['PUT', '/bills/1', { description: 'x' }], ['DELETE', '/bills/1'], ['POST', '/bills/1/pay', {}], ['POST', '/bills/1/unpay', {}],
        ['GET', '/banks?companyId=99'], ['POST', '/banks', { companyId: 99, name: 'x' }], ['PUT', '/banks/1', { name: 'x' }], ['DELETE', '/banks/1'], ['POST', '/banks/1/adjust', { balance: 1 }],
        ['POST', '/transfers', { companyId: 99, from_account_id: 1, to_account_id: 2, amount: 1 }], ['DELETE', '/transfers/1'],
        ['PUT', '/companies/99', { name: 'x' }], ['DELETE', '/companies/99', { confirm: 'Alheia' }],
        ['GET', '/partners?companyId=99'], ['POST', '/partners', { company_id: 99, name: 'x' }], ['PUT', '/partners/1', { name: 'x' }], ['DELETE', '/partners/1'],
        ...['fixed-expenses', 'payroll', 'prolabore', 'sales-channels', 'materials', 'products'].flatMap((r) => [
            ['POST', `/${r}`, { company_id: 99, name: 'x', employee_name: 'x', partner_name: 'x' }], ['PUT', `/${r}/1`, { name: 'x' }], ['DELETE', `/${r}/1`],
        ]),
        ...['fixed-expenses', 'payroll', 'prolabore', 'sales-channels', 'materials-full', 'products-list', 'pricing/settings', 'pricing/painel'].map((r) => ['GET', `/${r}?companyId=99`]),
        ['PUT', '/pricing/painel', { company_id: 99 }], ['PUT', '/pricing/settings', { company_id: 99 }], ['GET', '/pricing/ficha/1'],
        ['POST', '/product-boms', { product_id: 1, materials: [] }], ['GET', '/product-boms/1'],
        ['GET', '/price-calc?productId=1&channelId=1'], ['POST', '/pricing/simulate', { productId: 1, channelId: 1 }], ['POST', '/pricing/import-planilhas', { companyId: 99 }],
        // Só o administrador
        ['GET', '/admin/users'], ['POST', '/admin/users', {}], ['PUT', '/admin/users/1', {}], ['DELETE', '/admin/users/1'], ['POST', '/admin/impersonate', { targetUserId: 1 }], ['POST', '/admin/users/1/link', {}],
        ['GET', '/admin/offices'], ['POST', '/admin/offices', { name: 'x' }], ['PUT', '/admin/offices/1', {}], ['DELETE', '/admin/offices/1'],
        // Só o escritório
        ['GET', '/office'], ['PUT', '/office', {}], ['GET', '/office/people'], ['POST', '/office/people', {}], ['PUT', '/office/people/1', {}], ['DELETE', '/office/people/1'], ['POST', '/office/people/1/link', {}],
        ['POST', '/categories', { name: 'x', type: 'EXPENSE' }], ['PUT', '/categories/1', {}], ['DELETE', '/categories/1'],
    ];
    for (const [method, path, body] of routes) {
        const res = await call(method, path, body, session.token);
        assert.equal(res.status, 403, `${method} ${path} deveria recusar (veio ${res.status})`);
    }
    assert.deepEqual(leaks, [], 'consultas feitas antes de recusar');
});

test('acesso de consulta só lê', () => {
    const attempt = (role, method, path) => {
        let status = 200;
        blockReadOnly({ user: { role }, method, path }, { status: (c) => { status = c; return { json: () => {} }; } }, () => {});
        return status;
    };
    assert.equal(attempt('CLIENT', 'GET', '/api/months'), 200);
    assert.equal(attempt('CLIENT', 'PUT', '/api/entries'), 403);
    assert.equal(attempt('CLIENT', 'DELETE', '/api/companies/1'), 403);
    assert.equal(attempt('CLIENT', 'POST', '/api/pricing/simulate'), 200);
    assert.equal(attempt('CLIENT', 'POST', '/api/auth/change-password'), 200);
    assert.equal(attempt('ADMIN', 'PUT', '/api/entries'), 200);
});

/** Banco de mentira com duas empresas: a 1 é de quem está logado; o parceiro 900 é da empresa 2. */
test('conta detalhada não aceita cliente ou fornecedor de outra empresa', async (t) => {
    const user = { id: 5, full_name: 'Fulano', email: 'f@x.test', role: 'ADMIN', company_id: null, is_active: 1, password_hash: await passwords.hash('senha-de-teste') };
    const partners = [{ id: 10, company_id: 1 }, { id: 900, company_id: 2 }];
    const saved = [];
    let rolledBack = 0;
    const answer = async (sql, params = []) => {
        if (/FROM users WHERE id = \?/.test(sql)) return [[user]];
        if (COMPANY_QUERY.test(sql)) return [[{ id: 1, owner_id: 5, name: 'Minha' }]];
        if (/FROM partners WHERE company_id = \?/.test(sql)) return [partners.filter((p) => p.company_id === Number(params[0]) && params[1].includes(p.id))];
        if (/^INSERT INTO entry_details/.test(sql)) { saved.push(...params[0]); return [{}]; }
        return [/^(INSERT|UPDATE|DELETE)/.test(sql.trim()) ? { insertId: 77, affectedRows: 1 } : []];
    };
    const conn = { query: answer, execute: answer, beginTransaction: async () => {}, commit: async () => {}, rollback: async () => { rolledBack++; }, release: () => {} };
    const pool = { query: answer, execute: answer, getConnection: async () => conn };
    const secret = 'chave-de-teste-com-mais-de-32-letras';
    const server = createApp({ pool, secret }).listen(0);
    t.after(() => server.close());
    const token = createAuth({ pool, secret }).sign(user);
    const save = (partnerId) => fetch(`http://127.0.0.1:${server.address().port}/api/entries`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ companyId: 1, month: '2026-01', values: { revenue_product: 1 }, details: [{ type: 'REVENUE', amount: 1, description: 'x', partner_id: partnerId }] }),
    });

    assert.equal((await save(900)).status, 400, 'parceiro de outra empresa');
    assert.equal((await save(12345)).status, 400, 'parceiro que não existe: mesma resposta');
    assert.equal(saved.length, 0);
    assert.equal(rolledBack, 2, 'o mês inteiro é desfeito');
    assert.equal((await save(10)).status, 200);
    assert.equal((await save(null)).status, 200, 'sem parceiro continua valendo');
    assert.deepEqual(saved.map((d) => d[1]), [10, null]);
});

test('conta do Caixa não aceita banco, cliente nem categoria que não valem para a empresa', async (t) => {
    const user = { id: 5, full_name: 'Fulano', email: 'f@x.test', role: 'ADMIN', company_id: null, is_active: 1, password_hash: await passwords.hash('senha-de-teste') };
    const banks = [{ id: 1, company_id: 1, name: 'Meu', is_active: 1, opening_date: '2026-01-01' }, { id: 9, company_id: 2, name: 'Alheio', is_active: 1, opening_date: '2026-01-01' }];
    const partners = [{ id: 10, company_id: 1 }, { id: 900, company_id: 2 }];
    const categories = [{ id: 3, name: 'Aluguel', type: 'EXPENSE', dre_line: 'desp_administrativas' }, { id: 4, name: 'Vendas', type: 'REVENUE', dre_line: 'rec_produtos' }, { id: 6, name: 'Antiga (Balancete)', type: 'EXPENSE', dre_line: null }];
    const saved = [];
    const answer = async (sql, params = []) => {
        if (/FROM users WHERE id = \?/.test(sql)) return [[user]];
        if (COMPANY_QUERY.test(sql)) return [[{ id: 1, owner_id: 5, name: 'Minha' }]];
        if (/FROM bank_accounts WHERE id = \? AND company_id = \?/.test(sql)) return [banks.filter((b) => b.id === params[0] && b.company_id === params[1])];
        if (/FROM partners WHERE id = \? AND company_id = \?/.test(sql)) return [partners.filter((p) => p.id === params[0] && p.company_id === params[1])];
        if (/FROM categories WHERE id = \?/.test(sql)) return [categories.filter((c) => c.id === params[0])];
        if (/^INSERT INTO (bills|bank_transfers)/.test(sql)) { saved.push(sql.split(' ')[2]); return [{ insertId: 1 }]; }
        return [/^(INSERT|UPDATE|DELETE)/.test(sql.trim()) ? { insertId: 77, affectedRows: 1 } : []];
    };
    const conn = { query: answer, execute: answer, beginTransaction: async () => {}, commit: async () => {}, rollback: async () => {}, release: () => {} };
    const pool = { query: answer, execute: answer, getConnection: async () => conn };
    const secret = 'chave-de-teste-com-mais-de-32-letras';
    const server = createApp({ pool, secret }).listen(0);
    t.after(() => server.close());
    const token = createAuth({ pool, secret }).sign(user);
    const post = async (path, body) => (await fetch(`http://127.0.0.1:${server.address().port}/api${path}`, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` }, body: JSON.stringify({ companyId: 1, ...body }) })).status;
    const bill = { type: 'EXPENSE', description: 'Aluguel', amount: 100, due_date: '2026-01-10', category_id: 3 };

    assert.equal(await post('/bills', { ...bill, bank_account_id: 9 }), 400, 'banco de outra empresa');
    assert.equal(await post('/bills', { ...bill, partner_id: 900 }), 400, 'cliente de outra empresa');
    assert.equal(await post('/bills', { ...bill, category_id: 4 }), 400, 'categoria de entrada numa saída');
    assert.equal(await post('/bills', { ...bill, category_id: 6 }), 400, 'categoria sem lugar no resultado');
    assert.equal(await post('/bills', { ...bill, category_id: null }), 400, 'sem categoria');
    assert.equal(await post('/bills', { ...bill, amount: 0 }), 400);
    assert.equal(await post('/bills', { ...bill, due_date: '2026-02-30' }), 400, 'dia que não existe');
    assert.equal(await post('/transfers', { from_account_id: 1, to_account_id: 9, amount: 5 }), 400, 'transferir para banco de outra empresa');
    assert.deepEqual(saved, []);
    assert.equal(await post('/bills', { ...bill, bank_account_id: 1, partner_id: 10 }), 200);
    assert.deepEqual(saved, ['bills']);
});

test('acesso à conta de outra pessoa cai junto com o administrador que entrou', async () => {
    const admin = { id: 1, role: 'SUPER_ADMIN', is_active: 1, password_hash: 'hash-do-admin' };
    const person = { id: 5, role: 'ADMIN', is_active: 1, password_hash: 'hash-da-pessoa' };
    const rows = new Map([[1, admin], [5, person]]);
    const pool = { execute: async (sql, [id]) => [rows.has(id) ? [{ ...rows.get(id) }] : []] };
    const auth = createAuth({ pool, secret: 'chave-de-teste-com-mais-de-32-letras' });
    const enter = async (token) => {
        const req = { headers: { authorization: `Bearer ${token}` } };
        let status = 200;
        await auth.authenticate(req, { status: (s) => { status = s; return { json: () => {} }; } }, () => {});
        return { status, user: req.user };
    };
    const token = auth.sign(person, { expiresIn: '4h', admin });

    const inside = await enter(token);
    assert.equal(inside.status, 200);
    assert.equal(inside.user.id, 5);
    assert.equal(inside.user.impersonated_by, 1);
    for (const [change, why] of [[{ is_active: 0 }, 'desativado'], [{ role: 'ADMIN' }, 'deixou de ser administrador'], [{ password_hash: 'outro' }, 'trocou a senha']]) {
        rows.set(1, { ...admin, ...change });
        assert.equal((await enter(token)).status, 401, `administrador ${why}`);
    }
    rows.delete(1);
    assert.equal((await enter(token)).status, 401, 'administrador excluído');
    assert.equal((await enter(auth.sign(person))).status, 200, 'o login da própria pessoa não depende dele');
});

test('primeiro acesso: a senha gerada vai para um arquivo, nunca para o log', async (t) => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'primeiro-acesso-'));
    t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
    const file = path.join(dir, 'senha.txt');
    const logs = [];
    t.mock.method(console, 'log', (...a) => logs.push(a.join(' ')));
    const saved = process.env.ADMIN_PASSWORD;
    delete process.env.ADMIN_PASSWORD;
    t.after(() => { if (saved !== undefined) process.env.ADMIN_PASSWORD = saved; });
    const users = [];
    const conn = { execute: async (sql, params) => (sql.startsWith('SELECT') ? [[{ total: users.length }]] : (users.push(params), [{}])) };

    await seedFirstAdmin(conn, file);
    const password = fs.readFileSync(file, 'utf8').match(/^Senha: (.+)$/m)[1];
    assert.equal(await passwords.verify(password, users[0][1]), true, 'a senha do arquivo entra');
    assert.ok(logs.length > 0 && logs.every((l) => !l.includes(password)), 'o log não mostra a senha');

    users.length = 0;
    await assert.rejects(seedFirstAdmin(conn, file), /já existe/, 'não apaga a senha de outra instalação');
    assert.equal(users.length, 0);
});
