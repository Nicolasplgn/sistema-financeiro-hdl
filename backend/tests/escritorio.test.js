'use strict';

/** Escritório de contabilidade: quem vê o quê, extras, convites e importação de muitos clientes. */

const test = require('node:test');
const assert = require('node:assert/strict');
const { canAccess, canWriteBooks, createAccess, placeOf, extrasOf } = require('../services/security/access');
const { createLinks } = require('../services/security/links');
const { matchCompany, applyMemory, effective, countPending, accountKey, linesOf } = require('../services/import/drafts');
const { cnpjKey, isCnpj, findCnpj } = require('../lib/cnpj');
const { createAuth } = require('../middleware/auth');
const createAudit = require('../services/audit');
const createRegistryRouter = require('../routes/registry');
const { createAuthRouter } = require('../routes/auth');
const passwords = require('../services/security/passwords');

// Dois escritórios (1 e 2), uma empresa sem escritório e as pessoas de cada um.
const COMPANIES = [
    { id: 11, name: 'Cliente A', office_id: 1, owner_id: 50 }, { id: 12, name: 'Cliente B', office_id: 1, owner_id: 51 },
    { id: 21, name: 'Cliente C', office_id: 2, owner_id: 60 }, { id: 31, name: 'Sozinha', office_id: null, owner_id: 70 },
];
const P = {
    dono: { id: 1, role: 'SUPER_ADMIN' },
    chefe1: { id: 50, role: 'ADMIN', office_id: 1 }, equipe1: { id: 51, role: 'MANAGER', office_id: 1 }, chefe2: { id: 60, role: 'ADMIN', office_id: 2 },
    clienteA: { id: 80, role: 'CLIENT', company_id: 11 }, clienteAEdita: { id: 81, role: 'MANAGER', company_id: 11 },
    sozinha: { id: 70, role: 'ADMIN' }, saiu: { id: 51, role: 'MANAGER', office_id: null },
};
const see = (user) => COMPANIES.filter((c) => canAccess(user, c)).map((c) => c.id);
const write = (user) => COMPANIES.filter((c) => canWriteBooks(user, c)).map((c) => c.id);

test('escritório: cada um vê só o que é dele', () => {
    assert.deepEqual(see(P.dono), [11, 12, 21, 31]);
    assert.deepEqual(see(P.chefe1), [11, 12]);
    assert.deepEqual(see(P.equipe1), [11, 12]);
    assert.deepEqual(see(P.chefe2), [21]);
    assert.deepEqual(see(P.clienteA), [11], 'cliente não vê outro cliente do mesmo escritório');
    assert.deepEqual(see(P.clienteAEdita), [11]);
    assert.deepEqual(see(P.sozinha), [31], 'empresa sem escritório continua como antes');
    assert.deepEqual(see(P.saiu), [], 'quem saiu da equipe não vê nem as empresas que cadastrou');
    assert.equal(canAccess({ id: 9, role: 'CLIENT', office_id: 1 }, COMPANIES[0]), false, 'só equipe usa o escritório');
    assert.equal(canAccess({ id: 9, role: 'ADMIN', office_id: null }, { id: 1, office_id: null, owner_id: null }), false);
});

test('escritório: só a contabilidade lança os meses do cliente', () => {
    assert.deepEqual(write(P.chefe1), [11, 12]);
    assert.deepEqual(write(P.equipe1), [11, 12]);
    assert.deepEqual(write(P.clienteA), []);
    assert.deepEqual(write(P.clienteAEdita), [], 'cliente que cadastra custos não mexe no resultado');
    assert.deepEqual(write(P.sozinha), [31], 'sem escritório, a própria empresa lança');
    assert.deepEqual(write(P.dono), [11, 12, 21, 31]);
});

test('extras: vale o da empresa e, no escritório, o que ele contratou', async () => {
    assert.deepEqual(extrasOf({ extra_precos: 1, extra_caixa: 0 }), { precos: true, caixa: false });
    assert.deepEqual(extrasOf({ office_id: 1, extra_precos: 1, extra_caixa: 1, office_precos: 0, office_caixa: 1 }), { precos: false, caixa: true });
    assert.deepEqual(extrasOf({}), { precos: true, caixa: true }, 'empresa que já existia continua com tudo');

    const rows = [{ id: 11, office_id: 1, group_id: 4, extra_precos: 0, extra_caixa: 1 }, { id: 12, office_id: 1, group_id: 4, extra_precos: 1, extra_caixa: 1 }];
    const pool = { query: async (sql, [ids]) => [/FROM bills/.test(sql) ? [{ id: 5, company_id: 11 }] : Array.isArray(ids) ? rows.filter((r) => ids.includes(r.id)) : rows] };
    const access = createAccess(pool);
    const precos = access.withExtra('precos');
    await assert.rejects(precos.assertCompany(P.chefe1, 11), (e) => e.status === 403 && e.code === 'EXTRA_DESLIGADO');
    await assert.rejects(precos.assertRow(P.chefe1, 'bills', 5), (e) => e.code === 'EXTRA_DESLIGADO');
    assert.equal((await precos.assertCompany(P.chefe1, 12)).id, 12);
    assert.equal((await access.assertCompany(P.chefe1, 11)).id, 11, 'a DRE não depende do extra');
    assert.deepEqual((await precos.assertScope(P.chefe1, { groupId: 4 })).ids, [12], 'no grupo, só as que têm o extra');
    await assert.rejects(access.assertBooks(P.clienteAEdita, 12), (e) => e.status === 403);
});

test('escritório suspenso fecha a porta para a equipe e para os clientes', async () => {
    const state = { active: 1 };
    const users = new Map([[50, { ...P.chefe1, is_active: 1, password_hash: 'a' }], [80, { ...P.clienteA, is_active: 1, password_hash: 'b' }], [70, { ...P.sozinha, is_active: 1, password_hash: 'c' }]]);
    const pool = { execute: async (sql, [id]) => [/FROM users/.test(sql) ? [users.get(id)] : /FROM offices WHERE id/.test(sql) ? [{ is_active: state.active }] : COMPANIES.some((c) => c.id === id && c.office_id) ? [{ is_active: state.active }] : []] };
    const auth = createAuth({ pool, secret: 'chave-de-teste-com-mais-de-32-letras' });
    const enter = async (id) => {
        let status = 200;
        await auth.authenticate({ headers: { authorization: `Bearer ${auth.sign(users.get(id))}` } }, { status: (s) => { status = s; return { json: () => {} }; } }, () => {});
        return status;
    };
    assert.deepEqual([await enter(50), await enter(80), await enter(70)], [200, 200, 200]);
    state.active = 0;
    assert.deepEqual([await enter(50), await enter(80), await enter(70)], [401, 401, 200], 'quem não é do escritório não é afetado');
});

test('link de acesso: vale uma vez, guarda só o resumo e some quando há outro', async () => {
    const rows = [];
    const user = { id: 80, full_name: 'Cliente', is_active: 1, password_hash: 'x' };
    let queue = Promise.resolve();
    const answer = async (sql, params) => {
        if (/^DELETE FROM access_links/.test(sql)) { rows.length = 0; return [{}]; }
        if (/^INSERT INTO access_links/.test(sql)) { rows.push({ id: rows.length + 1, token_hash: params[1], purpose: params[2] }); return [{}]; }
        if (/FROM access_links/.test(sql)) return [rows.filter((r) => r.token_hash === params[0] && !r.used).map((r) => ({ link_id: r.id, purpose: r.purpose, ...user }))];
        if (/^UPDATE users/.test(sql)) { [user.password_hash] = params; return [{}]; }
        if (/^UPDATE access_links/.test(sql)) { rows.find((r) => r.id === params[0]).used = true; return [{}]; }
        throw new Error(sql);
    };
    // Uma transação por vez, como a trava FOR UPDATE do banco.
    const getConnection = async () => {
        let free;
        const before = queue;
        queue = new Promise((r) => { free = r; });
        await before;
        return { execute: answer, beginTransaction: async () => {}, commit: async () => {}, rollback: async () => {}, release: () => free() };
    };
    const links = createLinks({ execute: answer, getConnection });

    const first = await links.create(80, 'CONVITE', 50);
    assert.ok(first.token.length >= 40);
    assert.ok(!JSON.stringify(rows).includes(first.token), 'o banco não guarda o código');
    const second = await links.create(80, 'SENHA', 50);
    await assert.rejects(links.read(first.token), (e) => e.status === 410, 'o link antigo cai');
    assert.equal((await links.read(second.token)).full_name, 'Cliente');
    await assert.rejects(links.use(second.token, 'curta'), (e) => e.status === 400);
    const tries = await Promise.allSettled([links.use(second.token, 'senha-nova-1'), links.use(second.token, 'senha-nova-2')]);
    assert.deepEqual(tries.map((t) => t.status).sort(), ['fulfilled', 'rejected'], 'dois envios juntos: só um vale');
    await assert.rejects(links.read(second.token), (e) => e.status === 410);
    await assert.rejects(links.read(''), (e) => e.status === 410);
    user.is_active = 0;
    const third = await links.create(80, 'SENHA', 50);
    await assert.rejects(links.read(third.token), (e) => e.status === 410, 'acesso desativado');
});

test('CNPJ: com letras também vale, e a pontuação não importa', () => {
    assert.equal(cnpjKey('12.ABC.345/01DE-35'), '12ABC34501DE35');
    assert.ok(isCnpj('12.ABC.345/01DE-35') && isCnpj('11222333000181'));
    assert.ok(!isCnpj('1122233300018') && !isCnpj('11222333000AAA'));
    assert.equal(findCnpj('CNPJ / CEI : 12.ABC.345/01DE-35 IE 123'), '12.ABC.345/01DE-35');
    assert.equal(findCnpj('Período 01/01/2026 a 31/01/2026'), null);
});

test('arquivo de quem: CNPJ igual tem certeza; nome e filial pedem confirmação; sem pista, pergunta', () => {
    const list = [
        { id: 1, name: 'MOVEIS AURORA LTDA', trade_name: 'Móveis Aurora', tax_id: '11.222.333/0001-81' },
        { id: 2, name: 'PADARIA BOM DIA LTDA ME', trade_name: 'Bom Dia', tax_id: '44555666000199' },
        { id: 3, name: 'COMERCIO LTDA', trade_name: null, tax_id: null },
    ];
    const who = (reading, file = 'balancete.csv') => { const m = matchCompany({ topo: '', ...reading }, file, list); return [m.company?.id ?? null, m.sure, m.how]; };
    assert.deepEqual(who({ cnpj: '11222333000181' }), [1, true, 'cnpj']);
    assert.deepEqual(who({ cnpj: '11.222.333/0002-62' }), [1, false, 'filial']);
    assert.deepEqual(who({ cnpj: '99.888.777/0001-00', topo: 'MOVEIS AURORA' }), [null, false, 'desconhecido'], 'CNPJ de fora nunca é trocado pelo nome');
    assert.deepEqual(who({ topo: 'Empresa: MÓVEIS AURORA LTDA' }), [1, false, 'nome']);
    assert.deepEqual(who({}, 'padaria bom dia 2026-11.xlsx'), [2, false, 'nome']);
    assert.deepEqual(who({ topo: 'Comércio Ltda balancete' }), [null, false, 'sem-cnpj'], 'nome que toda empresa tem não reconhece ninguém');
    assert.deepEqual(who({ topo: 'MOVEIS AURORA e PADARIA BOM DIA' }), [null, false, 'sem-cnpj'], 'dois nomes: não escolhe');
});

test('memória: o que a pessoa escolheu volta no mês seguinte, só naquela empresa', () => {
    const conta = (id, codigo, nome, linha, conferir = false) => ({ id, codigo, nome, linha, conferir });
    const maio = { contas: [conta('5', '3.1.09', 'Fretes diversos', null, true), conta('6', '3.1.10', 'Aluguel', 'desp_administrativas'), conta('7', '1.1.05', 'Banco X tarifas', 'fora', true)] };
    assert.equal(countPending(maio, {}), 2);
    const escolhas = { 5: { line: 'desp_comerciais', by: 'pessoa' }, 7: { line: 'fora', by: 'pessoa' } };
    assert.equal(countPending(maio, escolhas), 0, 'concordar com a sugestão também resolve');

    const lembrado = new Map(maio.contas.filter((c) => escolhas[c.id]).map((c) => [accountKey(c), escolhas[c.id].line]));
    const junho = { contas: [conta('9', '3.1.09', 'FRETES  DIVERSOS', null, true), conta('10', '1.1.05', 'Banco X tarifas', 'fora', true), conta('11', '3.1.09', 'Fretes internacionais', null, true)] };
    const aplicado = applyMemory(junho, {}, lembrado);
    assert.deepEqual(effective(junho, aplicado).map((c) => [c.linha, c.origem, c.conferir]), [['desp_comerciais', 'memoria', false], ['fora', 'memoria', false], [null, 'sugestao', true]], 'nome novo no mesmo código é perguntado');
    // Trocar a empresa tira o que era da memória da outra e mantém o que a pessoa escolheu.
    const trocado = applyMemory(junho, { ...aplicado, 11: { line: 'custo_vendas', by: 'pessoa' } }, new Map());
    assert.deepEqual(linesOf(trocado), { 11: 'custo_vendas' });
});

/**
 * O histórico guarda de quem é o assunto, não de quem agiu: o cliente do escritório
 * pode ter uma empresa particular, e a equipe também. Um banco de mentira guarda as
 * linhas e responde às duas consultas que importam.
 */
test('histórico: o escritório não vê o que as pessoas dele fazem em empresas de fora', async () => {
    const companies = [{ id: 11, office_id: 1 }, { id: 21, office_id: null }, { id: 12, office_id: 2 }];
    const saved = [];
    const pool = {
        execute: async (sql, [user, , action, , office, company]) => {
            assert.match(sql, /INSERT INTO audit_logs/);
            saved.push({ user, action, office: office ?? companies.find((c) => c.id === company)?.office_id ?? null });
            return [{}];
        },
    };
    const logAction = createAudit(pool);
    const client = { id: 7, role: 'MANAGER', company_id: 11 };
    const staff = { id: 3, role: 'MANAGER', office_id: 1 };
    await logAction(client, 'NO_ESCRITORIO', '', { companyId: 11 });
    await logAction(client, 'PARTICULAR', '', { companyId: 21 });
    await logAction(staff, 'PARTICULAR_DA_EQUIPE', '', { companyId: 21 });
    await logAction(staff, 'SEM_INFORMAR', '');
    await logAction(client, 'LOGIN', '', placeOf(client));
    await logAction(staff, 'LOGIN', '', placeOf(staff));
    await logAction({ id: 1, role: 'SUPER_ADMIN', company_id: 11 }, 'LOGIN_DO_DONO', '', placeOf({ id: 1, role: 'SUPER_ADMIN', company_id: 11 }));
    assert.deepEqual(saved.map((r) => [r.user, r.action, r.office]), [
        [7, 'NO_ESCRITORIO', 1], [7, 'PARTICULAR', null], [3, 'PARTICULAR_DA_EQUIPE', null], [3, 'SEM_INFORMAR', null],
        [7, 'LOGIN', 1], [3, 'LOGIN', 1], [1, 'LOGIN_DO_DONO', null],
    ]);

    // Leitura: a consulta filtra só pelo escritório do registro e pela própria pessoa, sem olhar de quem é o acesso.
    const asked = [];
    const router = createRegistryRouter({ pool: { query: async (sql, values) => { asked.push({ sql, values }); return [[]]; } }, access: {}, logAction });
    const read = async (user) => {
        const layer = router.stack.find((l) => l.route?.path === '/audit-logs');
        await new Promise((resolve, reject) => { layer.route.stack[0].handle({ user, query: {} }, { json: resolve }, reject); });
        return asked.pop();
    };
    const team = await read({ id: 4, role: 'ADMIN', office_id: 1 });
    assert.match(team.sql, /WHERE \(office_id = \? OR \(office_id IS NULL AND user_id = \?\)\) ORDER/);
    assert.deepEqual(team.values, [1, 4]);
    const alone = await read(client);
    assert.match(alone.sql, /WHERE user_id = \? ORDER/);
    assert.deepEqual(alone.values, [7]);
});

/** Chama uma rota direto, sem servidor: devolve o que ela responderia. */
const callRoute = (router, method, path, req) => new Promise((resolve, reject) => {
    const layer = router.stack.find((l) => l.route?.path === path && l.route.methods[method]);
    layer.route.stack[0].handle({ params: {}, query: {}, body: {}, ...req }, { json: resolve }, reject);
});

test('empresa que sai do escritório não vira de quem a cadastrou por ele', async () => {
    const move = async (company, officeId, clientId) => {
        let saved;
        const pool = { query: async (sql, values) => {
            if (/^UPDATE companies SET/.test(sql)) [saved] = values;
            if (/FROM offices WHERE id/.test(sql)) return [[{ id: officeId }]];
            // Só é cliente quem está ligado a esta empresa e não é da equipe.
            if (/FROM users WHERE id = \? AND company_id = \? AND office_id IS NULL/.test(sql)) return [values[0] === clientId && values[1] === company.id ? [{ id: clientId }] : []];
            return [[]];
        } };
        const router = createRegistryRouter({ pool, access: { assertManage: async () => company }, logAction: async () => {} });
        await callRoute(router, 'put', '/companies/:id', { user: P.dono, params: { id: company.id }, body: { name: company.name, tax_regime: 'SIMPLES', office_id: officeId } });
        return saved;
    };
    const company = { id: 12, name: 'Cliente B', tax_regime: 'SIMPLES', office_id: 1, owner_id: 51 };
    assert.equal((await move(company, null)).owner_id, P.dono.id, 'sem escritório, fica com o administrador do sistema');
    assert.equal((await move(company, 2)).owner_id, null, 'no escritório novo, não leva o dono do antigo');
    assert.equal((await move({ ...company, owner_id: 80 }, null, 80)).owner_id, 80, 'o próprio cliente continua dono');
    assert.equal(Object.hasOwn(await move({ ...company, office_id: null }, 1), 'owner_id'), false, 'entrar num escritório não mexe no dono');
    assert.equal(Object.hasOwn(await move(company, 1), 'owner_id'), false, 'mudar só o cadastro não mexe no dono');
});

test('trocar a senha ou desativar o acesso anula o link que estava solto', async () => {
    const before = await passwords.hash('senha-antiga');
    const asked = [];
    const pool = { execute: async (sql, values) => {
        asked.push(sql.trim().split(' SET ')[0].split(' WHERE ')[0]);
        return [/^SELECT \* FROM users/.test(sql) ? [{ id: 80, full_name: 'Cliente', role: 'CLIENT', company_id: null, is_active: 1, password_hash: before, values }] : /COUNT/.test(sql) ? [{ total: 5 }] : { affectedRows: 1 }];
    } };
    pool.query = pool.execute;
    const router = createAuthRouter({ pool, auth: { sign: () => 'token' }, access: { assertAdmin: () => {}, assertCompany: async () => {} }, logAction: async () => {} });
    const changes = async (method, path, req) => { asked.length = 0; await callRoute(router, method, path, req); return asked.filter((s) => !s.startsWith('SELECT')); };
    const both = ['DELETE FROM access_links', 'UPDATE users'];
    assert.deepEqual(await changes('post', '/auth/change-password', { user: { id: 80, role: 'CLIENT' }, body: { current: 'senha-antiga', next: 'outra-senha-boa' } }), both);
    const edit = (body) => changes('put', '/admin/users/:id', { user: P.dono, params: { id: 80 }, body });
    assert.deepEqual(await edit({ password: 'outra-senha-boa' }), both);
    assert.deepEqual(await edit({ is_active: false }), both);
    assert.deepEqual(await edit({ full_name: 'Outro nome' }), ['UPDATE users'], 'mudar só o nome não derruba o convite');
});
