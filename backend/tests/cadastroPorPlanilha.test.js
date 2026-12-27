'use strict';

/** Cadastro por planilha e despesas da DRE no preço: só regras, sem banco. */

const test = require('node:test');
const assert = require('node:assert/strict');
const { plan, preview, parseDay, CODE } = require('../services/sheets/engine');
const { KINDS } = require('../services/sheets/kinds');
const { averages, recovery } = require('../services/pricing/structure');

/** Banco de mentira: responde pela tabela citada na consulta. */
const db = (tables) => ({ query: async (sql) => { const t = Object.keys(tables).find((k) => sql.includes(`FROM ${k}`)); return [tables[t] ?? []]; } });
const ctx = (tables) => ({ conn: db(tables), user: { id: 1, role: 'ADMIN' }, company: { id: 7 } });
const run = async (kind, tables, abas) => preview(await plan(KINDS[kind], Object.entries(abas).map(([nome, linhas]) => ({ nome, linhas })), ctx(tables)));

test('datas do jeito que o Excel e as pessoas escrevem', () => {
    assert.equal(parseDay(46027), '2026-01-05');
    assert.equal(parseDay('5/1/2026'), '2026-01-05');
    assert.equal(parseDay('2026-01-05'), '2026-01-05');
    assert.equal(parseDay('31/02/2026'), null);
    assert.equal(parseDay('ontem'), null);
});

test('célula vazia não apaga e linha igual não conta como mudança', async () => {
    const partners = [{ id: 1, name: 'Mercado', type: 'CLIENT', tax_id: '11.222.333/0001-81', phone: '1', email: null }, { id: 2, name: 'Moinho', type: 'SUPPLIER' }];
    const { abas: [a] } = await run('parceiros', { partners }, { 'Clientes e fornecedores': [[CODE, 'Nome *', 'Tipo *', 'Telefone'], ['1', 'Mercado', 'Cliente', ''], ['', 'moinho', 'Os dois', '22']] });
    assert.deepEqual([a.novos, a.mudam, a.iguais, a.erros], [0, 1, 1, 0]);
    assert.deepEqual(a.linhas[0].mudancas, [{ campo: 'Tipo', tipo: 'escolha', de: 'Fornecedor', para: 'Os dois' }, { campo: 'Telefone', tipo: 'texto', de: null, para: '22' }]);
});

test('código de outra empresa, nome repetido e linha repetida são recusados', async () => {
    const partners = [{ id: 1, name: 'Igual', type: 'CLIENT' }, { id: 2, name: 'Igual', type: 'CLIENT' }];
    const { abas: [a] } = await run('parceiros', { partners }, { P: [[CODE, 'Nome', 'Tipo'], ['999', 'De outro', 'Cliente'], ['', 'Igual', 'Cliente'], ['', 'Novo', 'Cliente'], ['', 'Novo', 'Cliente'], ['', 'Sem tipo', '']] });
    assert.deepEqual(a.linhas.map((l) => [l.linha, l.situacao]), [[2, 'erro'], [3, 'erro'], [4, 'novo'], [5, 'erro'], [6, 'erro']]);
    assert.match(a.linhas[0].erros[0], /não existe aqui/);
    assert.match(a.linhas[1].erros[0], /mais de um cadastro igual/);
    assert.match(a.linhas[3].erros[0], /Repete a linha 4/);
    assert.match(a.linhas[4].erros[0], /Falta preencher Tipo/);
});

test('a assinatura muda quando o cadastro muda depois da prévia', async () => {
    const file = { 'Custos fixos': [['Descrição', 'Valor por mês'], ['Aluguel', 4800]] };
    const at = (amount) => run('custos', { fixed_expenses: [{ id: 1, name: 'Aluguel', amount }] }, file);
    assert.equal((await at(4500)).assinatura, (await at(4500)).assinatura);
    assert.notEqual((await at(4500)).assinatura, (await at(4600)).assinatura);
});

test('ficha técnica: nome ou modelo do mesmo produto não conta como mudança', async () => {
    const tables = { materials: [{ id: 1, name: 'Farinha', is_national: 1, price_national: 4 }], products: [{ id: 2, name: 'Pão francês', sku: 'PF-01' }], product_boms: [{ id: 3, product_id: 2, material_id: 1, product: 'PF-01', material: 'Farinha', quantity: 0.05 }] };
    const send = async (quantity) => (await run('fichas', tables, { 'Ficha técnica': [['Produto', 'Material', 'Quantidade'], ['Pão francês', 'farinha', quantity]] })).abas.find((a) => a.id === 'ficha');
    assert.deepEqual([(await send(0.05)).iguais, (await send(0.06)).mudam], [1, 1]);
    assert.deepEqual((await send(0.06)).linhas[0].mudancas.map((m) => m.campo), ['Quantidade']);
});

test('célula estragada vira erro na linha, não derruba a leitura', async () => {
    const [aba] = (await run('custos', {}, { 'Custos fixos': [['Descrição', 'Valor por mês'], ['Aluguel', NaN], ['Energia', Infinity]] })).abas;
    assert.deepEqual([aba.erros, aba.novos], [2, 0]);
    const folha = (await run('custos', {}, { Folha: [['Nome', 'Salário', 'Admissão'], ['Pessoa Exemplo', 2000, NaN]] })).abas.find((x) => x.linhas.length > 0);
    assert.match(folha.linhas[0].erros[0], /não é uma data/);
});

test('arquivo que não é o modelo é recusado com explicação', async () => {
    await assert.rejects(run('custos', {}, { Plan1: [['qualquer', 'coisa'], [1, 2]] }), /Baixe o modelo/);
    await assert.rejects(run('custos', {}, { 'Custos fixos': [['Descrição', 'Valor por mês']] }), /sem nenhuma linha/);
});

const month = (m, v) => ({ id: m, period_start: `${m}-01`, ...v });
test('média da DRE: junta anos diferentes, e comissão e juros ficam à parte', () => {
    const entries = [month('2025-12', { revenue_product: 1000, tax_icms: 100, expenses_total: 300 }), month('2026-01', { revenue_product: 3000, tax_icms: 300, expenses_total: 500 })];
    const d = (entry_id, dre_line, amount) => ({ entry_id, type: 'EXPENSE', dre_line, amount, description: dre_line, category_name: '' });
    const a = averages(entries, [d('2025-12', 'desp_pessoal', 200), d('2025-12', 'desp_comerciais', 100), d('2026-01', 'desp_pessoal', 400), d('2026-01', 'desp_financeiras', 60)], 'LUCRO_PRESUMIDO');
    assert.deepEqual([a.de, a.ate, a.meses, a.pessoal, a.comerciais, a.financeiras, a.sem_detalhe, a.outras], ['2025-12', '2026-01', 2, 300, 50, 30, 20, 20]);
    assert.deepEqual([a.vendas, a.impostos_percentual], [2000, 10]);
});

test('o preço devolve as despesas inteiras só na meta', () => {
    const channel = (x) => ({ sales_target: 1000, fixed_cost_share_percent: 50, prolabore_share_percent: 50, payroll_share_percent: 50, icms_out_percent: 10, ...x });
    const r = recovery([channel(), channel({ sales_target: 3000, icms_out_percent: 18, commission_percent: 5 }), channel({ sales_target: 0 })], { fixed: 100, prolabore: 100, payroll: 200 });
    assert.deepEqual(r, { meta: 4000, na_meta: 400, impostos_percentual: 16, cobra_venda: true, cobra_financeiro: false });
});

test('milhares de linhas contra milhares de cadastros não prendem o servidor', async () => {
    const many = Array.from({ length: 4000 }, (_, i) => i);
    const start = performance.now();
    const { abas: [a] } = await run('parceiros', { partners: many.map((i) => ({ id: i + 1, name: `Fornecedor ${i}`, type: 'CLIENT' })) }, { P: [['Nome', 'Tipo'], ...many.map((i) => [`fornecedor ${i * 2}`, 'Cliente'])] });
    assert.deepEqual([a.iguais, a.novos], [2000, 2000]);
    // Comparando um por um, levava perto de um minuto.
    assert.ok(performance.now() - start < 5000, 'a comparação ficou lenta de novo');
});

test('ficha técnica acha o material e o produto criados na mesma planilha, e recusa nome repetido', async () => {
    const tables = { materials: [{ id: 1, name: 'Cola', is_national: 1, price_national: 4 }, { id: 2, name: 'cola', is_national: 1, price_national: 5 }], products: [], product_boms: [] };
    const { abas } = await run('fichas', tables, {
        Materiais: [['Material', 'Preço sem IPI', 'Origem'], ['Tábua', 9, 'Nacional']], Produtos: [['Produto', 'Modelo'], ['Mesa', 'M-1']],
        'Ficha técnica': [['Produto', 'Material', 'Quantidade'], ['m-1', 'tabua', 2], ['Mesa', 'Cola', 1], ['Mesa', 'Prego', 1]],
    });
    const ficha = abas.find((x) => x.id === 'ficha').linhas;
    assert.deepEqual(ficha.map((l) => l.situacao), ['novo', 'erro', 'erro']);
    assert.match(ficha[1].erros[0], /mais de um material chamado/);
    assert.match(ficha[2].erros[0], /"Prego" não está no sistema/);
});
