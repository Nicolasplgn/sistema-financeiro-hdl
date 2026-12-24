'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { addDays, addMonths, dayInMonth, daysBetween, isDay } = require('../lib/dates');
const { planInstallments, planMonthly, nextMonthFor, settlement, monthsFromBills, forecast } = require('../services/finance/bills');
const { buildStatement } = require('../services/finance/statement');
const { LINES, lineOf, DEFAULT_CATEGORIES } = require('../services/finance/lines');
const { suggestionsFrom } = require('../services/finance/costs');
const { byMonth, sumTotals, entryTotals } = require('../services/finance/totals');
const { buildOverview } = require('../services/finance/overview');
const { buildHealth } = require('../services/finance/health');
const { expenseCoverage, groupAccounts, rankPartners } = require('../services/finance/details');
const { createMonths } = require('../services/finance/months');
const dre = require('../services/dre/engine');

const HOJE = '2026-12-24';
const near = (a, b, msg) => assert.ok(Math.abs(a - b) < 0.005, `${msg ?? ''} ${a} ≠ ${b}`);

test('datas: sem fuso, com fim de mês e ano bissexto', () => {
    assert.equal(addDays('2026-12-31', 1), '2027-01-01');
    assert.equal(addMonths('2026-11', 2), '2027-01');
    assert.equal(addMonths('2026-01', -1), '2025-12');
    assert.equal(dayInMonth('2027-02', 31), '2027-02-28');
    assert.equal(dayInMonth('2028-02', 31), '2028-02-29');
    assert.equal(daysBetween('2026-12-24', '2027-01-05'), 12);
    assert.equal(isDay('2027-02-29'), false);
    assert.equal(isDay('2027-01-05'), true);
    assert.equal(isDay('05/01/2027'), false);
});

test('parcelas: somam o total e não perdem o dia combinado', () => {
    const p = planInstallments({ total: 100, count: 3, firstDue: '2027-01-31' });
    assert.deepEqual(p.map((x) => x.amount), [33.33, 33.33, 33.34]);
    assert.deepEqual(p.map((x) => x.due_date), ['2027-01-31', '2027-02-28', '2027-03-31']);
    near(planInstallments({ total: '18400.07', count: 7, firstDue: '2027-01-10' }).reduce((a, x) => a + x.amount, 0), 18400.07);
});

test('conta mensal: gera só o que falta e respeita o mês a que pertence', () => {
    const folha = { first_month: '2027-01-01', due_day: 5, competence_offset: -1, last_month: null, generated_until: null };
    const plan = planMonthly(folha, '2027-03');
    assert.deepEqual(plan.map((p) => [p.installment, p.due_date, p.competence]), [[1, '2027-01-05', '2026-12'], [2, '2027-02-05', '2027-01'], [3, '2027-03-05', '2027-02']]);
    assert.deepEqual(planMonthly({ ...folha, generated_until: '2027-03-01' }, '2027-04').map((p) => p.installment), [4], 'continua de onde parou');
    assert.deepEqual(planMonthly({ ...folha, generated_until: '2027-03-01' }, '2027-03'), [], 'o que foi excluído não volta');
    assert.equal(planMonthly({ ...folha, last_month: '2027-02-01' }, '2027-12').length, 2, 'termina no último mês');
    assert.deepEqual(planMonthly({ ...folha, due_day: 31 }, '2027-03').map((p) => p.due_date), ['2027-01-31', '2027-02-28', '2027-03-31']);
    assert.equal(nextMonthFor(HOJE, 24), '2026-12');
    assert.equal(nextMonthFor(HOJE, 5), '2027-01');
});

// Os mesmos valores do desenho que foi aprovado.
const conta = (type, dias, amount) => ({ type, due_date: addDays(HOJE, dias), amount: String(amount), paid_date: null });
const DESENHO = [
    conta('EXPENSE', -6, 2129.34), conta('REVENUE', -4, 12600), conta('EXPENSE', 0, 338.9), conta('EXPENSE', 4, 18400), conta('REVENUE', 5, 31500), conta('EXPENSE', 12, 84485.87),
    conta('EXPENSE', 12, 6000), conta('REVENUE', 15, 22900), conta('EXPENSE', 18, 4500), conta('REVENUE', 19, 38750), conta('EXPENSE', 27, 9800),
];

test('previsão: acusa o dia em que vai faltar e se cobrar os atrasados resolve', () => {
    const f = forecast({ today: HOJE, balance: 68010, bills: DESENHO, days: 30 });
    assert.equal(f.dias.length, 31);
    assert.equal(f.falta.desde, '2027-01-05');
    near(f.falta.valor, 11844.11);
    assert.equal(f.falta.cobrar_resolve, true);
    assert.deepEqual(f.menor, { dia: '2027-01-05', saldo: -11844.11 });
    assert.deepEqual([f.receber.qtd, f.pagar.qtd, f.atrasado.receber.valor, f.atrasado.pagar.valor], [3, 6, 12600, 2129.34]);

    // Recebeu o atrasado: sai da lista e entra no saldo.
    const recebido = forecast({ today: HOJE, balance: 80610, bills: DESENHO.filter((b) => b.amount !== '12600'), days: 30 });
    assert.equal(recebido.falta, null);
    near(recebido.menor.saldo, 755.89);
});

test('previsão: atrasado a pagar sai hoje; atrasado a receber só conta quando chegar', () => {
    const f = forecast({ today: HOJE, balance: 100, bills: [conta('EXPENSE', -10, 30), conta('REVENUE', -10, 500)], days: 30 });
    assert.deepEqual(f.dias.map((d) => d.saldo), Array(31).fill(70));
    const vazio = forecast({ today: HOJE, balance: 0, bills: [], days: 60 });
    assert.equal(vazio.dias.length, 61);
    assert.equal(vazio.falta, null);
    const naoResolve = forecast({ today: HOJE, balance: 0, bills: [conta('EXPENSE', 1, 100), conta('REVENUE', -1, 40)] });
    assert.equal(naoResolve.falta.cobrar_resolve, false);
});

test('pagar com juros ou desconto: a diferença vira resultado financeiro no mês do pagamento', () => {
    const base = { amount: '100.00', paid_date: '2027-01-08' };
    assert.equal(settlement({ ...base, type: 'EXPENSE', paid_amount: '100.00' }), null);
    assert.equal(settlement({ ...base, type: 'EXPENSE', paid_amount: null, paid_date: null }), null);
    const s = (type, paid) => { const r = settlement({ ...base, type, paid_amount: paid }); return [r.type, r.dre_line, r.amount, r.month]; };
    assert.deepEqual(s('EXPENSE', '103.50'), ['EXPENSE', 'desp_financeiras', 350, '2027-01']);
    assert.deepEqual(s('EXPENSE', '90'), ['REVENUE', 'rec_financeiras', 1000, '2027-01']);
    assert.deepEqual(s('REVENUE', '104'), ['REVENUE', 'rec_financeiras', 400, '2027-01']);
    assert.deepEqual(s('REVENUE', '80'), ['EXPENSE', 'desp_financeiras', 2000, '2027-01']);
});

const bill = (type, line, category, amount, extra = {}) => ({ company_id: 1, type, dre_line: line, category_name: category, description: `Cobrança de ${category}`, amount: String(amount), competence: '2026-12-01', due_date: '2027-01-10', paid_date: null, paid_amount: null, partner_id: null, partner_name: null, ...extra });
const DEZEMBRO = [
    bill('REVENUE', 'rec_produtos', 'Venda de produção própria', 50000, { partner_id: 7, partner_name: 'Loja Centro' }),
    bill('REVENUE', 'rec_servicos', 'Prestação de serviços', 1000.1),
    bill('REVENUE', 'capital', 'Empréstimo recebido', 30000),
    bill('EXPENSE', 'ded_icms', 'ICMS', 6000),
    bill('EXPENSE', 'irpj', 'IRPJ', 900),
    bill('EXPENSE', 'custo_vendas', 'Mercadoria e matéria-prima', 15000, { partner_id: 8, partner_name: 'Fornecedor Sul' }),
    bill('EXPENSE', 'desp_pessoal', 'Folha de pagamento', 12000),
    bill('EXPENSE', 'desp_administrativas', 'Aluguel', 4500),
    bill('EXPENSE', 'desp_financeiras', 'Tarifas de banco', 89.9),
    bill('EXPENSE', 'capital', 'Parcela de empréstimo', 2500),
    bill('EXPENSE', 'desp_administrativas', 'Energia elétrica', 700, { paid_date: '2026-12-20', paid_amount: '714.20' }),
];
const starts = new Map([['1', '2026-12']]);

test('mês somado das contas: Início, Análise e DRE dão o mesmo lucro', () => {
    const [entry, ...rest] = monthsFromBills({ bills: DEZEMBRO, starts, today: HOJE });
    assert.equal(rest.length, 0);
    assert.equal(entry.origem, 'contas');
    assert.equal(entry.parcial, true);
    const t = entryTotals(entry);
    near(t.faturamento, 51000.1);
    near(t.impostos, 6900);
    near(t.compras, 15000);
    near(t.despesas, 12000 + 4500 + 89.9 + 700 + 14.2);
    near(t.saidas_capital, 2500, 'parcela de empréstimo não é despesa');
    near(t.outras_receitas, 0, 'empréstimo recebido não é receita');

    const year = dre.buildYear({ entries: [entry], details: entry.detalhes, regime: 'LUCRO_REAL' });
    const line = (id) => year.lines.find((l) => l.id === id).total;
    near(line('lucro_liquido'), t.lucro_liquido);
    assert.equal(year.conferencia.confere, true);
    near(year.conferencia.despesas_detalhadas_percentual, 100);
    near(line('desp_pessoal'), -12000, '"Folha de pagamento" é pessoal pela categoria, não pelo nome');
    near(line('desp_administrativas'), -5200);
    near(line('desp_financeiras'), -104.1, 'tarifa mais os juros da energia');
    near(line('desp_nao_detalhadas'), 0);
    assert.ok(year.accounts.some((a) => a.line === 'ded_icms' && a.total === -6000), 'o ICMS abre em contas');
    assert.ok(year.accounts.some((a) => a.line === 'rec_produtos' && a.total === 50000));

    const overview = buildOverview({ year: 2026, today: HOJE, entries: [entry], firstMonth: '2026-12' });
    near(overview.total.lucro_liquido, t.lucro_liquido);
    near(sumTotals(byMonth([entry])).lucro_liquido, t.lucro_liquido);
    assert.equal(overview.meses[11].situacao, 'lancado');
    assert.equal(overview.meses[11].parcial, true);
    assert.equal(expenseCoverage([entry], entry.detalhes).percentual, 100);
    assert.deepEqual(rankPartners(entry.detalhes, 'REVENUE'), [{ nome: 'Loja Centro', total: 50000 }]);
    assert.equal(groupAccounts(entry.detalhes)[0].total, 50000);
});

test('os totais digitados valem sozinhos: as contas do mesmo mês não somam de novo', async () => {
    const digitado = { id: 5, company_id: 1, period_start: '2026-12-01', revenue_product: '80000.00', expenses_total: '30000.00' };
    const outra = { ...DEZEMBRO[0], company_id: 2 };
    const pool = {
        query: async (sql) => {
            if (/FROM monthly_entries WHERE/.test(sql)) return [[digitado]];
            if (/FROM companies/.test(sql)) return [[{ id: 1, bills_from: '2026-12-01' }, { id: 2, bills_from: '2026-12-01' }]];
            return [[...DEZEMBRO, outra]];
        },
    };
    const rows = await createMonths(pool, { today: () => HOJE }).entries([1, 2]);
    assert.deepEqual(rows.map((r) => [r.company_id, r.origem]).sort(), [[1, 'totais'], [2, 'contas']], 'a origem é por empresa e mês');
    near(sumTotals(byMonth(rows)).faturamento, 130000);
});

test('contas não fazem mês futuro nem mês de antes de usar o Caixa parecer lançado', () => {
    const soltas = [bill('EXPENSE', 'desp_administrativas', 'Aluguel', 10, { competence: '2027-01-01' }), bill('EXPENSE', 'desp_administrativas', 'Aluguel', 10, { competence: '2026-06-01' })];
    assert.deepEqual(monthsFromBills({ bills: soltas, starts, today: HOJE }), []);
    assert.deepEqual(monthsFromBills({ bills: DEZEMBRO, starts: new Map(), today: HOJE }), [], 'empresa que ainda não usa o Caixa');
    assert.deepEqual(monthsFromBills({ bills: [DEZEMBRO[2]], starts, today: HOJE }), [], 'só empréstimo não faz um mês de resultado');
    const fechado = monthsFromBills({ bills: DEZEMBRO, starts, today: '2027-01-03' });
    assert.equal(fechado[0].parcial, false);
});

test('mês corrente somado das contas não derruba a nota, a previsão nem vira alerta de prejuízo', () => {
    const digitados = ['01', '02', '03'].map((m, i) => ({ id: i, period_start: `2026-${m}-01`, origem: 'totais', revenue_product: 1000 * (i + 1), expenses_total: 500 }));
    const [dez] = monthsFromBills({ bills: [bill('EXPENSE', 'desp_pessoal', 'Folha de pagamento', 9000)], starts, today: HOJE });
    const entries = [...digitados, dez];
    const months = byMonth(entries);
    const saude = buildHealth({ year: 2026, today: HOJE, months, total: sumTotals(months), goal: 12000 });
    assert.equal(saude.nota.mes, '2026-03');
    near(saude.previsao, 4000);
    assert.equal(saude.meta.meses_restantes, 1, 'dezembro ainda pode vender');
    const { pendencias } = buildOverview({ year: 2026, today: HOJE, entries, firstMonth: '2026-01' });
    assert.ok(!pendencias.some((p) => p.id.startsWith('prejuizo:2026-12')));
    const venda = pendencias.find((p) => p.id === 'sem-venda:2026-12');
    assert.match(venda.titulo, /Dezembro ainda não tem venda lançada/);
    assert.equal(venda.acao.para, '/caixa?nova=entrada');
});

test('categoria nova num mês digitado não estraga o detalhamento das despesas', () => {
    const entry = { id: 1, period_start: '2026-05-01', revenue_product: 10000, tax_icms: 700, expenses_total: 1000, patrimonial_movements: 400 };
    const details = [
        { entry_id: 1, type: 'EXPENSE', amount: 1000, description: '', category_name: 'Folha de pagamento', dre_line: 'desp_pessoal' },
        { entry_id: 1, type: 'EXPENSE', amount: 700, description: '', category_name: 'ICMS', dre_line: 'ded_icms' },
        { entry_id: 1, type: 'EXPENSE', amount: 400, description: '', category_name: 'Parcela de empréstimo', dre_line: 'capital' },
    ];
    const year = dre.buildYear({ entries: [entry], details, regime: 'LUCRO_REAL' });
    assert.equal(year.lines.find((l) => l.id === 'desp_pessoal').total, -1000);
    assert.equal(year.lines.find((l) => l.id === 'desp_nao_detalhadas').total, 0);
    assert.equal(expenseCoverage([entry], details).percentual, 100);
});

test('toda linha de categoria existe na DRE, e toda categoria inicial tem linha', () => {
    const ids = new Set(dre.structure('LUCRO_REAL').map((l) => l.id));
    for (const l of LINES) assert.ok(l.id === 'capital' || ids.has(l.id), l.id);
    for (const [type, line, name] of DEFAULT_CATEGORIES) assert.ok(lineOf(type, line), name);
    assert.equal(new Set(DEFAULT_CATEGORIES.map(([type, , name]) => `${type}|${name}`)).size, DEFAULT_CATEGORIES.length);
});

test('extrato: saldo linha a linha, transferência neutra e pagamento de antes do saldo inicial', () => {
    const banks = [{ id: 1, name: 'Itaú', opening_date: '2026-11-01', opening_balance: '0' }, { id: 2, name: 'Sicoob', opening_date: '2026-12-10', opening_balance: '500.00' }];
    const paid = (id, type, day, amount, bank) => ({ id, type, description: `Conta ${id}`, paid_date: day, paid_amount: String(amount), bank_account_id: bank });
    const bills = [paid(1, 'REVENUE', '2026-12-02', 1000, 1), paid(2, 'EXPENSE', '2026-12-05', 50, 2), paid(3, 'EXPENSE', '2026-12-15', 200.5, 2)];
    const transfers = [
        { id: 1, from_account_id: 1, to_account_id: 2, from_name: 'Itaú', to_name: 'Sicoob', amount: '300', transfer_date: '2026-12-12' },
        { id: 2, from_account_id: 1, to_account_id: null, amount: '10', transfer_date: '2026-12-20', description: 'Acerto de saldo' },
    ];
    const period = { from: '2026-12-01', to: '2026-12-31' };
    const todos = buildStatement({ opening: 100, banks, bills, transfers, ...period });
    assert.deepEqual(todos.linhas.map((l) => [l.dia, l.valor, l.saldo, l.mexe_no_saldo]), [
        ['2026-12-02', 1000, 1100, true], ['2026-12-05', -50, 1100, false], ['2026-12-10', 500, 1600, true], ['2026-12-12', 0, 1600, true], ['2026-12-15', -200.5, 1399.5, true], ['2026-12-20', -10, 1389.5, true],
    ]);
    near(todos.inicial + todos.saldos_iniciais + todos.entrou - todos.saiu, todos.final);
    const itau = buildStatement({ opening: 100, banks: [banks[0]], bills, transfers, ...period });
    assert.deepEqual(itau.linhas.map((l) => l.valor), [1000, -300, -10]);
    near(itau.final, 790);
    near(itau.inicial + itau.saldos_iniciais + itau.entrou - itau.saiu, itau.final);
});

test('custos de Preços viram sugestões: folha numa linha só e categoria certa', () => {
    const categories = DEFAULT_CATEGORIES.filter(([t]) => t === 'EXPENSE').map(([, dre_line, name], i) => ({ id: i + 1, name, dre_line }));
    const name = (id) => categories.find((c) => c.id === id).name;
    const fixed = ['AGUA', 'ALUGUEL', 'ALUGUEL SISTEMA', 'ENERGIA ELÉTRICA', 'HONORÁRIOS ADVOCATICIOS', 'TAXA DE MAUTENÇÃO DE CONTA', 'MANUTENÇÃO COMPUTADOR', 'VALE TRANSPORTE', 'COISA QUALQUER'].map((n, i) => ({ id: i + 1, name: n, amount: '10.00' }));
    const s = suggestionsFrom({ fixed, payroll: { pessoas: 22, total: '84485.87' }, prolabore: { pessoas: 0, total: null }, categories, taken: new Set(['fixed:2']) });
    assert.deepEqual([s[0].nome, s[0].valor, s[0].previous_month, name(s[0].category_id)], ['Folha de pagamento', 84485.87, true, 'Folha de pagamento']);
    assert.equal(s.length, 10, 'sem pró-labore cadastrado, não sugere');
    assert.deepEqual(s.slice(1).map((x) => name(x.category_id)), ['Água', 'Aluguel', 'Sistemas e assinaturas', 'Energia elétrica', 'Contador e advogado', 'Tarifas de banco', 'Manutenção e consertos', 'Benefícios e vales', 'Outras despesas']);
    assert.equal(s[4].nome, 'Energia elétrica');
    assert.deepEqual(s.filter((x) => x.ja_tem).map((x) => x.origin), ['fixed:2']);
});
