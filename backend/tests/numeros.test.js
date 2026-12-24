'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { entryTotals, sumTotals, byMonth } = require('../services/finance/totals');
const { buildOverview, monthRange, monthStatus } = require('../services/finance/overview');
const { buildHealth, nextByTrend } = require('../services/finance/health');
const dre = require('../services/dre/engine');
const dreSpreadsheet = require('../services/import/dreSpreadsheet');

const near = (a, b, msg) => assert.ok(Math.abs(a - b) < 0.005, `${msg ?? ''} ${a} ≠ ${b}`);
const entry = (month, fields) => ({ id: month, period_start: `2026-${String(month).padStart(2, '0')}-01`, ...fields });
const COMPLETO = {
    revenue_product: '100000.00', revenue_resale: 20000, revenue_service: 5000, revenue_rent: 1000, revenue_other: 3000,
    tax_icms: 12000, tax_difal: 500, tax_pis: 1650, tax_cofins: 7600, tax_iss: 250, tax_fust: 10, tax_funtell: 5,
    tax_irpj: 1500, tax_additional_irpj: 200, tax_csll: 900,
    purchases_total: 40000, expenses_total: 30000, patrimonial_movements: 7000,
};

test('totais do mês: outras receitas ficam fora do faturamento e da sobra da operação', () => {
    const t = entryTotals(COMPLETO);
    near(t.faturamento, 126000);
    near(t.outras_receitas, 3000);
    near(t.impostos, 24615);
    near(Object.values(t.tributos).reduce((a, b) => a + b, 0), t.impostos, 'soma dos tributos');
    near(t.operacao, 126000 - 24615 - 40000 - 30000);
    near(t.lucro_liquido, t.operacao + 3000);
    near(t.saidas_capital, 7000);
});

test('os números do Início são os mesmos da DRE', () => {
    const entries = [entry(1, COMPLETO), entry(2, { revenue_product: 50000, tax_icms: 3000, tax_csll: 100, expenses_total: 60000, revenue_other: 40 })];
    const total = sumTotals(byMonth(entries));
    const report = dre.buildYear({ entries, details: [], regime: 'LUCRO_REAL' });
    const line = (id) => report.lines.find((l) => l.id === id).total;
    near(total.faturamento, line('receita_bruta'));
    near(total.receita_liquida, line('receita_liquida'));
    near(total.lucro_liquido, line('lucro_liquido'));
    near(total.margem_liquida, (line('lucro_liquido') / line('receita_liquida')) * 100);
});

test('totais vazios não viram NaN nem margem falsa', () => {
    const t = sumTotals([]);
    assert.equal(t.faturamento, 0);
    assert.equal(t.margem_liquida, null);
    assert.equal(entryTotals({ revenue_product: null, expenses_total: 'x' }).operacao, 0);
});

test('situação dos meses: pendente só depois do primeiro lançamento e antes do mês corrente', () => {
    const s = monthStatus({ year: 2026, launched: new Set(['2026-03', '2026-04']), firstMonth: '2026-03', today: '2026-07-15' }).map((m) => m.situacao);
    assert.deepEqual(s, ['antes', 'antes', 'lancado', 'lancado', 'pendente', 'pendente', 'aberto', 'futuro', 'futuro', 'futuro', 'futuro', 'futuro']);
    assert.equal(monthRange(['2026-06', '2026-07', '2026-08']), 'junho a agosto');
    assert.equal(monthRange(['2026-03', '2026-05', '2026-06']), 'março, maio e junho');
    assert.equal(monthRange(['2026-03']), 'março');
});

const painelBase = {
    parametros: { rateio_total: false }, avisos: [],
    canais: [{ id: 1, name: 'Online', sales_target: 0, profit_margin_percent: 5 }, { id: 2, name: 'B2B', sales_target: 1000, profit_margin_percent: 0 }],
    produtos: [{ id: 10, sku: 'X32', itens: 3, allocation_percent: 100 }, { id: 11, sku: 'X52', itens: 0, allocation_percent: 0 }],
    precos: [
        { product_id: 10, channel_id: 1, status: 'SEM_BASE' }, { product_id: 10, channel_id: 2, status: 'OK' },
        { product_id: 11, channel_id: 1, status: 'SEM_BASE' }, { product_id: 11, channel_id: 2, status: 'SEM_CUSTO' },
    ],
};

test('pendências: cada item diz o que falta e para onde ir', () => {
    const overview = buildOverview({
        year: 2026, today: '2026-06-10', firstMonth: '2026-01',
        entries: [entry(1, { revenue_product: 100000, expenses_total: 60000 }), entry(2, { revenue_product: 100000, revenue_other: 90000, expenses_total: 120000 })],
        coverage: { percentual: 31, meses_sem_detalhe: ['2026-01'] },
        painel: painelBase, goal: null,
    });
    const byId = Object.fromEntries(overview.pendencias.map((p) => [p.id.split(':')[0], p]));
    assert.equal(byId.meses.titulo, '3 meses sem lançamento');
    assert.equal(byId.meses.acao.para, '/resultado/meses/2026-03');
    assert.match(byId.outras.titulo, /Fevereiro tem R\$ 90\.000 em outras receitas/);
    assert.match(byId.prejuizo.titulo, /Fevereiro fechou no vermelho em R\$ 20\.000/);
    assert.equal(byId['precos-sem-base'].titulo, '2 de 4 preços ainda sem cálculo');
    assert.equal(byId['lucro-zero'].acao.para, '/precos/10/2');
    assert.equal(byId['sem-ficha'].acao.para, '/precos/fichas/11');
    assert.ok(byId.detalhe && byId.meta);
    for (const p of overview.pendencias) assert.ok(p.titulo && p.detalhe && p.acao.texto && p.acao.para.startsWith('/'), p.id);
});

test('aviso conferido some, mas volta se o valor mudar', () => {
    const args = (other) => ({ year: 2026, today: '2026-03-10', firstMonth: '2026-01', goal: 1, entries: [entry(1, { revenue_product: 100, revenue_other: other }), entry(2, { revenue_product: 100 })] });
    const [notice] = buildOverview(args(90)).pendencias;
    assert.ok(notice.dispensavel);
    const dismissed = new Set([notice.id]);
    assert.equal(buildOverview({ ...args(90), dismissed }).pendencias.length, 0);
    assert.equal(buildOverview({ ...args(95), dismissed }).pendencias.length, 1);
});

test('ano anterior: compara só os mesmos meses', () => {
    const prev = (m, v) => ({ ...entry(m, { revenue_product: v }), period_start: `2025-${String(m).padStart(2, '0')}-01` });
    const o = buildOverview({ year: 2026, today: '2026-03-10', firstMonth: '2025-01', goal: 1, entries: [entry(1, { revenue_product: 150 })], previousEntries: [prev(1, 100), prev(2, 999)] });
    assert.equal(o.anterior.total.faturamento, 100);
    assert.equal(o.anterior.meses, 1);
});

test('saúde: nota pela operação, meta e previsão', () => {
    const months = byMonth([entry(1, { revenue_product: 1000, expenses_total: 900 }), entry(2, { revenue_product: 2000, revenue_other: 99999, expenses_total: 1900 })]);
    const h = buildHealth({ year: 2026, today: '2026-10-05', months, total: sumTotals(months), goal: 12000 });
    assert.equal(h.nota.nota, 70, '50 + 0 (margem de 5%) + 20 (cresceu); outras receitas não contam');
    near(h.previsao, 3000);
    assert.equal(h.meta.meses_restantes, 3, 'outubro, novembro e dezembro');
    near(h.meta.por_mes, 3000);
    assert.equal(nextByTrend([]), null);
    assert.equal(buildHealth({ year: 2026, today: '2026-10-05', months: [], total: sumTotals([]), goal: null }).nota, null);
});

test('DRE em planilha: siglas só como palavra inteira e linhas estranhas são avisadas', () => {
    const csv = 'Conta;;;Jan;Fev\nReceita de vendas;;;1.000,50;(200,00)\nISS;;;10;0\nComissões;;;5;5\nMistério;;;7;0\nVazia;;;0;0';
    const r = dreSpreadsheet.parse(Buffer.from(csv), 'dre 2026.csv');
    assert.equal(r.year, '2026');
    assert.deepEqual(r.months.map((m) => m.period), ['2026-01', '2026-02']);
    assert.deepEqual(r.months[0].columns, { revenue_product: 1000.5, tax_icms: 10, expenses_total: 5 });
    assert.deepEqual(r.ignored, ['Mistério']);
});

test('DRE anual consolidada entra em dezembro', () => {
    const csv = ';;;Conta;31/12/2025\nS;;;TOTAL;999\nA;;;Receita de vendas;5.000,00\nA;;;Despesas gerais;(1.000,00)';
    const r = dreSpreadsheet.parse(Buffer.from(csv), 'x.csv');
    assert.equal(r.annual, true);
    assert.deepEqual(r.months.map((m) => [m.period, m.columns]), [['2025-12', { revenue_product: 5000, expenses_total: 1000 }]]);
});
