'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const XLSX = require('xlsx');
const balancete = require('../services/import/balancete');
const { buildYear } = require('../services/dre/engine');

const near = (a, b, m) => assert.ok(Math.abs(a - b) < 0.005, `${m ?? ''} ${a} ≠ ${b}`);
const file = (rows, { head = 'Código;Classificação;Descrição;Saldo Anterior;Débito;Crédito;Saldo Atual', period = 'Período: 01/03/2026 a 31/03/2026' } = {}) => Buffer.from(['Empresa Exemplo LTDA', period, head, ...rows].join('\n'));
const read = (rows, options) => balancete.read(file(rows, options), 'arquivo.csv');
const lineOfAccount = (r, name) => { const c = r.contas.find((x) => x.nome === name); assert.ok(c, `falta ${name}`); return c.linha; };
/** { nome: linha esperada } */
const expectLines = (r, expected) => assert.deepEqual(Object.fromEntries(Object.keys(expected).map((n) => [n, lineOfAccount(r, n)])), expected);

/** Um plano completo, com os grupos na ordem pedida. */
const plan = (n) => [
    `1;1;ATIVO;50.000,00;133.000,00;60.000,00;123.000,00`, `2;1.1;CAIXA E BANCOS;50.000,00;133.000,00;60.000,00;123.000,00`, `3;1.1.01;BANCO DO BAIRRO;50.000,00;133.000,00;60.000,00;123.000,00`,
    `10;2;PASSIVO;50.000,00;3.000,00;15.000,00;62.000,00`, `11;2.1;PASSIVO CIRCULANTE;50.000,00;3.000,00;15.000,00;62.000,00`, `12;2.1.01;ICMS A RECOLHER;10.000,00;0,00;15.000,00;25.000,00`, `13;2.1.02;EMPRÉSTIMOS BANCÁRIOS;40.000,00;3.000,00;0,00;37.000,00`,
    `20;${n.receita};RECEITAS;0;17.000,00;133.000,00;0`, `21;${n.receita}.1;RECEITA BRUTA DE VENDAS E SERVIÇOS;0;0;131.000,00;0`,
    `22;${n.receita}.1.01;VENDA DE MERCADORIAS;0;0;100.000,00;0`, `23;${n.receita}.1.02;PRESTAÇÃO DE SERVIÇOS;0;0;30.000,00;0`, `24;${n.receita}.1.03;ALUGUÉIS;0;0;1.000,00;0`,
    `25;${n.receita}.2;(-) DEDUÇÕES DA RECEITA BRUTA;0;17.000,00;0;0`, `26;${n.receita}.2.01;ICMS;0;15.000,00;0;0`, `27;${n.receita}.2.02;DEVOLUÇÕES DE VENDAS;0;2.000,00;0;0`,
    `28;${n.receita}.3;RECEITAS FINANCEIRAS;0;0;2.000,00;0`, `29;${n.receita}.3.01;JUROS DE APLICAÇÃO;0;0;2.000,00;0`,
    `30;${n.custo};CUSTOS;0;40.000,00;500,00;0`, `31;${n.custo}.1;CUSTO DAS MERCADORIAS VENDIDAS;0;40.000,00;0;0`, `32;${n.custo}.2;DEVOLUÇÃO DE COMPRAS;0;0;500,00;0`,
    `40;${n.despesa};DESPESAS;0;16.000,00;500,00;0`, `41;${n.despesa}.1;DESPESAS COMERCIAIS;0;5.000,00;0;0`, `42;${n.despesa}.1.01;COMISSÕES SOBRE VENDAS;0;3.000,00;0;0`, `43;${n.despesa}.1.02;FRETES SOBRE VENDAS;0;2.000,00;0;0`,
    `44;${n.despesa}.2;DESPESAS ADMINISTRATIVAS;0;11.000,00;500,00;0`, `45;${n.despesa}.2.01;SALÁRIOS;0;6.000,00;0;0`, `46;${n.despesa}.2.02;ALUGUÉIS;0;4.000,00;500,00;0`, `47;${n.despesa}.2.03;PROVISÃO PARA CSLL;0;1.000,00;0;0`,
];

const checkPlan = (rows) => {
    const r = read(rows);
    assert.equal(r.mes, '2026-03');
    assert.equal(r.mes_certo, true);
    assert.equal(r.confere, true);
    assert.deepEqual(r.avisos, []);
    assert.deepEqual(r.contas.filter((c) => !c.linha), [], 'nada fica sem resposta num plano com nomes claros');
    expectLines(r, {
        'BANCO DO BAIRRO': 'fora', 'ICMS A RECOLHER': 'fora', 'EMPRÉSTIMOS BANCÁRIOS': 'capital', 'VENDA DE MERCADORIAS': 'rec_mercadorias', 'PRESTAÇÃO DE SERVIÇOS': 'rec_servicos',
        ICMS: 'ded_icms', 'DEVOLUÇÕES DE VENDAS': 'rec_mercadorias', 'JUROS DE APLICAÇÃO': 'rec_financeiras', 'CUSTO DAS MERCADORIAS VENDIDAS': 'custo_vendas', 'DEVOLUÇÃO DE COMPRAS': 'custo_vendas',
        'COMISSÕES SOBRE VENDAS': 'desp_comerciais', 'FRETES SOBRE VENDAS': 'desp_comerciais', 'SALÁRIOS': 'desp_pessoal', 'PROVISÃO PARA CSLL': 'csll',
    });
    assert.deepEqual(r.contas.filter((c) => c.nome === 'ALUGUÉIS').map((c) => c.linha).sort(), ['desp_administrativas', 'rec_alugueis'], 'o mesmo nome cai no lado do grupo dele');
    const { columns, details } = balancete.resolve(r);
    assert.deepEqual(columns, {
        revenue_resale: 98000, revenue_service: 30000, revenue_rent: 1000, revenue_other: 2000, tax_icms: 15000, tax_csll: 1000,
        purchases_total: 39500, expenses_total: 14500, patrimonial_movements: 3000,
    });
    near(details.find((d) => d.description === 'DEVOLUÇÕES DE VENDAS').amount, -2000, 'devolução entra negativa');
    near(details.find((d) => d.description === 'DEVOLUÇÃO DE COMPRAS').amount, -500);
    assert.equal(details.some((d) => /BANCO|RECOLHER|EMPR/.test(d.description)), false);
};

test('balancete: 3 receita, 4 custo, 5 despesa', () => checkPlan(plan({ receita: '3', custo: '4', despesa: '5' })));
test('balancete: 3 despesa, 4 receita, 5 custo', () => checkPlan(plan({ receita: '4', custo: '5', despesa: '3' })));
test('balancete: tudo dentro de "3 contas de resultado"', () => checkPlan(['19;3;CONTAS DE RESULTADO;0;73.000,00;134.000,00;0', ...plan({ receita: '3.1', custo: '3.2', despesa: '3.3' })]));
test('balancete: códigos sem ponto não contam o grupo e a conta', () => {
    const rows = plan({ receita: '3', custo: '4', despesa: '5' }).map((l) => { const c = l.split(';'); c[1] = c[1].replace(/\./g, ''); return c.join(';'); });
    checkPlan(rows);
});
test('balancete: código e nome na mesma célula, sintética marcada com S', () => {
    const rows = plan({ receita: '3', custo: '4', despesa: '5' }).map((l) => { const c = l.split(';'); return [c[0], /\.\d\d$/.test(c[1]) ? '' : 'S', `${c[1]}  ${c[2]}`, c[3], '', c[4], c[5], c[6]].join(';'); });
    const r = balancete.read(file(rows, { head: 'Conta;S;Classificação;Saldo Ant.;;Débito;Crédito;Saldo' }), 'x.csv');
    near(balancete.resolve(r).columns.revenue_resale, 98000);
});
test('balancete: em Excel dá o mesmo resultado que em CSV', () => {
    const rows = file(plan({ receita: '3', custo: '4', despesa: '5' })).toString().split('\n').map((l) => l.split(';').map((c, i) => (i > 2 && balancete.parseValue(c) !== null ? balancete.parseValue(c) : c)));
    const book = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(book, XLSX.utils.aoa_to_sheet(rows), 'Balancete');
    const r = balancete.read(XLSX.write(book, { type: 'buffer', bookType: 'xlsx' }), 'balancete.xlsx');
    near(balancete.resolve(r).columns.expenses_total, 14500);
    near(balancete.resolve(r).columns.revenue_resale, 98000);
});

const OLD_HEAD = 'Código;Classificação;Tipo;Descrição;Entrada;Saída;Saldo';
test('balancete: o plano gerencial de antes (1 receita … 14 fora) dá as mesmas colunas', () => {
    const r = balancete.read(file([
        '1;1;T;RECEITAS OPERACIONAIS;120.000,00;0,00;0', '2;1.1.001;A;VENDA DE PRODUTOS;100.000,00;0,00;0',
        '3;2.1.001;A;ICMS;0,00;9.000,00;0', '4;2.1.002;A;DAS;0,00;1.000,00;0', '5;2.1.003;A;COMISSÃO;0,00;700,00;0', '6;2.1.004;A;IRPJ ADICIONAL;0,00;300,00;0',
        '7;3.1.001;A;(-) CUSTO DO PRODUTO VENDIDO - CPV;0,00;40.000,00;0', '8;3.1.002;A;FRETE SOBRE COMPRAS;0,00;500,00;0',
        '9;4.1.001;A;SALÁRIOS;0,00;20.000,00;0', '10;4.1.002;A;FRETES SOBRE VENDAS;0,00;800,00;0', '11;5.1.001;A;DIVERSOS;0,00;250,00;0',
        '12;6.1.001;A;OUTRAS RECEITAS NÃO OPERACIONAIS;4.000,00;0,00;0', '13;14.1.001;A;PAGAMENTO DE FINANCIAMENTO;0,00;6.000,00;0',
    ], { head: OLD_HEAD, period: 'Emissão: 31/05/2026' }), 'balancete.csv');
    assert.deepEqual([r.mes, r.mes_certo], ['2026-05', false], 'data de emissão é só um palpite do mês');
    assert.deepEqual(balancete.resolve(r).columns, {
        revenue_product: 120000, tax_icms: 10000, tax_additional_irpj: 300, purchases_total: 40500, expenses_total: 21750, revenue_other: 4000, patrimonial_movements: 6000,
    });
    const hidden = r.contas.find((c) => /diferença do grupo/.test(c.nome));
    near(hidden.credito, 20000);
    assert.equal(hidden.conferir, true, 'a diferença entra, mas aparece para conferir');
});

test('balancete: "Entrada/Saída" sem grupos; o lado sai dos próprios valores', () => {
    const r = balancete.read(file(['1;3.1.1;A;VENDA DE MERCADORIAS;0,00;70.000,00;70.000,00', '2;4.1.1;A;ALUGUEIS;4.500,00;0,00;4.500,00'], { head: OLD_HEAD }), 'b.csv');
    assert.deepEqual(balancete.resolve(r).columns, { revenue_resale: 70000, expenses_total: 4500 });
});

test('balancete: o que não dá para saber fica para a pessoa escolher', () => {
    const r = read(['1;3;RECEITAS;0;0;900,00;0', '2;3.1;VENDAS;0;0;900,00;0', '3;7.1;CONTA TRANSITÓRIA ALFA;0;150,00;0;0', '4;7.2;ACERTO BETA;0;0;80,00;0']);
    const pending = r.contas.filter((c) => !c.linha);
    assert.deepEqual(pending.map((c) => c.nome), ['CONTA TRANSITÓRIA ALFA', 'ACERTO BETA']);
    assert.throws(() => balancete.resolve(r), /Falta dizer onde entram 2 contas/);
    const { columns } = balancete.resolve(r, { [pending[0].id]: 'desp_administrativas', [pending[1].id]: 'fora' });
    assert.deepEqual(columns, { revenue_product: 900, expenses_total: 150 });
    // Trocar de lado recalcula o sinal; linha inventada ou conta de outro arquivo não passam.
    near(balancete.resolve(r, { [pending[0].id]: 'outras_receitas', [pending[1].id]: 'fora' }).columns.revenue_other, -150);
    assert.throws(() => balancete.resolve(r, { [pending[0].id]: 'linha_que_nao_existe', [pending[1].id]: 'fora' }), /linha válida/);
    assert.throws(() => balancete.resolve(r, { 999: 'fora' }), /não são deste arquivo/);
});

test('balancete: nomes que enganam', () => {
    const r = read([
        '1;3;DESPESAS;0;0;0;0', '2;3.1;DESPESAS COM VENDAS;0;0;0;0', '3;3.1.1;VENDAS;0;0;0;0', '4;3.1.1.1;BRINDES;0;100,00;0;0', '5;3.2;RECEITAS E DESPESAS FINANCEIRAS;0;0;0;0',
        '6;3.2.1;DESCONTOS OBTIDOS;0;0;40,00;0', '7;3.2.2;ENCARGOS DIVERSOS;0;60,00;0;0', '8;4;RECEITAS;0;0;0;0', '9;4.1;VENDAS CANCELADAS;0;500,00;0;0', '10;4.2;VENDA DE PRODUTOS;0;0;9.000,00;0',
        '11;4.3;COFINS SOBRE VENDAS;0;270,00;0;0', '12;5;CUSTOS;0;0;0;0', '13;5.1;CUSTO DAS VENDAS;0;3.000,00;0;0', '14;5.2;PIS SOBRE COMPRAS;0;0;33,00;0',
    ]);
    expectLines(r, {
        BRINDES: 'desp_comerciais', 'DESCONTOS OBTIDOS': 'rec_financeiras', 'ENCARGOS DIVERSOS': 'desp_financeiras', 'VENDAS CANCELADAS': 'rec_produtos',
        'COFINS SOBRE VENDAS': 'ded_cofins', 'CUSTO DAS VENDAS': 'custo_vendas', 'PIS SOBRE COMPRAS': 'custo_vendas',
    });
    const { columns } = balancete.resolve(r);
    near(columns.revenue_product, 8500);
    near(columns.purchases_total, 2967);
    assert.equal(columns.tax_icms, undefined, '"Custo DAS vendas" não é a guia DAS');
});

test('balancete: código reduzido, sem hierarquia, não vira grupo e conta', () => {
    const r = read(['5;5;VENDA DE PRODUTOS;0;0;1.000,00;0', '52;52;SALÁRIOS;0;300,00;0;0', '523;523;ENERGIA ELÉTRICA;0;50,00;0;0']);
    assert.deepEqual(balancete.resolve(r).columns, { revenue_product: 1000, expenses_total: 350 });
});

test('balancete: negativo isolado é estorno; coluna toda negativa é só o jeito de escrever', () => {
    const head = ['1;3;RECEITAS;0;0;0;0', '2;3.1;VENDA DE PRODUTOS;0;0;1.000,00;0', '3;4;DESPESAS;0;0;0;0'];
    near(balancete.resolve(read([...head, '4;4.1;SALÁRIOS;0;300,00;0;0', '5;4.2;ENERGIA;0;200,00;0;0', '6;4.3;INTERNET;0;-50,00;0;0'])).columns.expenses_total, 450);
    near(balancete.resolve(read([...head, '4;4.1;SALÁRIOS;0;-300,00;0;0', '5;4.2;ENERGIA;0;-200,00;0;0'])).columns.expenses_total, 500);
});

test('balancete: avisa quando o arquivo não fecha ou repete conta', () => {
    const rows = plan({ receita: '3', custo: '4', despesa: '5' });
    const loose = [...rows, '90;9;OUTRAS CONTAS;0;0;0;0', '91;9.1;AJUSTE;0;500,00;0;0'];
    assert.match(read(loose).avisos.join(' '), /não fecham/);
    const twice = read([...rows, rows.find((l) => l.startsWith('45;'))]);
    assert.match(twice.avisos.join(' '), /não fecham.*DESPESAS ADMINISTRATIVAS/);
});

test('balancete: recusa o que daria número errado', () => {
    const rows = plan({ receita: '3', custo: '4', despesa: '5' });
    assert.throws(() => read(rows, { period: 'Período: 01/01/2026 a 31/05/2026' }), /Exporte um balancete para cada mês/);
    assert.throws(() => balancete.read(Buffer.from('Conta;Descrição;Saldo\n3.1;VENDAS;100,00'), 'x.csv'), /só tem saldo/);
    assert.throws(() => balancete.read(Buffer.from('qualquer coisa'), 'x.csv'), /débito e crédito/);
    assert.throws(() => read(rows.filter((l) => /^(\d;|1\d;)/.test(l))), /não é só de ativo e passivo/);
    // Encerramento: a receita do ano sai pelo débito e a despesa pelo crédito.
    assert.throws(() => read(['1;3;RECEITAS;0;0;0;0', '2;3.1;VENDAS;500.000,00;600.000,00;100.000,00;0,00', '3;4;DESPESAS;0;0;0;0', '4;4.1;SALÁRIOS;80.000,00;8.000,00;88.000,00;0,00', '5;4.2;ENERGIA;9.000,00;1.000,00;10.000,00;0,00']), /encerramento/);
});

test('balancete: o mês sai do período, da competência ou do nome do arquivo', () => {
    const rows = plan({ receita: '3', custo: '4', despesa: '5' });
    const month = (period, name = 'x.csv') => { const r = balancete.read(file(rows, { period }), name); return [r.mes, r.mes_certo]; };
    assert.deepEqual(month('Competência: 04/2026'), ['2026-04', true]);
    assert.deepEqual(month('Mês: novembro de 2025'), ['2025-11', true]);
    assert.deepEqual(month('Emissão: 05/12/2026', 'balancete_2026-11.csv'), ['2026-11', false], 'o nome do arquivo vale mais que a data de impressão');
    assert.deepEqual(month('sem data'), [null, false]);
});

test('balancete: a DRE usa a linha conferida e mostra devolução e estorno', () => {
    const r = read([...plan({ receita: '3', custo: '4', despesa: '5' }), '48;5.2.04;ESTORNO DE ENERGIA;0;0;300,00;0', '49;5.2.05;JUROS PAGOS;0;900,00;0;0']);
    const juros = r.contas.find((c) => c.nome === 'JUROS PAGOS');
    assert.equal(juros.linha, 'desp_financeiras');
    // A pessoa discorda do nome: o lugar escolhido é o que vale na DRE.
    const { columns, details } = balancete.resolve(r, { [juros.id]: 'desp_administrativas' });
    const dre = buildYear({
        entries: [{ id: 1, period_start: '2026-03-01', ...columns }],
        details: details.map((d) => ({ entry_id: 1, type: d.type, amount: d.amount, description: d.description, dre_line: d.line, category_name: 'x (Balancete)' })),
    });
    const line = (id) => dre.lines.find((l) => l.id === id).values[2];
    assert.equal(line('desp_financeiras'), 0);
    near(line('desp_nao_detalhadas'), 0, 'um estorno não pode derrubar o detalhamento do mês');
    for (const l of dre.lines.filter((x) => x.kind === 'item' && x.values[2] !== 0)) {
        near(dre.accounts.filter((a) => a.line === l.id).reduce((s, a) => s + a.values[2], 0), l.values[2], `contas de ${l.id}`);
    }
    assert.equal(dre.conferencia.confere, true);
});

/** [código, nome, lado (D ou C), linha esperada]. Sem lado, é grupo. */
const OFFICE = [
    ['1', 'ATIVO'], ['1.1', 'ATIVO CIRCULANTE'], ['1.1.1', 'DISPONIVEL'], ['1.1.1.01', 'CAIXA GERAL', 'C', 'fora'], ['1.1.2', 'CLIENTES'], ['1.1.2.01', 'DUPLICATAS A RECEBER', 'D', 'fora'], ['1.1.3.01', 'ICMS A RECUPERAR', 'D', 'fora'], ['1.1.4.01', 'DESPESAS ANTECIPADAS DE SEGUROS', 'D', 'fora'], ['1.2.1.01', '(-) DEPRECIAÇÃO ACUMULADA', 'C', 'fora'],
    ['2', 'PASSIVO'], ['2.1', 'PASSIVO CIRCULANTE'], ['2.1.1.01', 'FORNECEDORES NACIONAIS', 'C', 'fora'], ['2.1.2', 'EMPRÉSTIMOS E FINANCIAMENTOS'], ['2.1.2.01', 'CAPITAL DE GIRO BANCO X', 'D', 'capital'], ['2.1.3.01', 'SALÁRIOS A PAGAR', 'D', 'fora'], ['2.2', 'PASSIVO NÃO CIRCULANTE'], ['2.2.1.01', 'FINANCIAMENTO DE MÁQUINAS', 'D', 'fora'], ['2.3', 'PATRIMÔNIO LÍQUIDO'], ['2.3.1.01', 'RECEITAS DE EXERCÍCIOS FUTUROS', 'C', 'fora'],
    ['3', 'CONTAS DE RESULTADO - CUSTOS E DESPESAS'], ['3.1', 'CUSTOS DOS PRODUTOS VENDIDOS'], ['3.1.1', 'CUSTO DIRETO DA PRODUÇÃO'], ['3.1.1.01', 'MATÉRIA-PRIMA', 'D', 'custo_vendas'], ['3.1.1.02', 'SALÁRIOS E ORDENADOS', 'D', 'custo_vendas'], ['3.1.1.03', 'ENERGIA ELÉTRICA', 'D', 'custo_vendas'], ['3.1.1.04', '(-) ICMS SOBRE COMPRAS', 'C', 'custo_vendas'],
    ['3.2', 'DESPESAS OPERACIONAIS'], ['3.2.1', 'DESPESAS ADMINISTRATIVAS'], ['3.2.1.01', 'PRÓ-LABORE', 'D', 'desp_pessoal'], ['3.2.1.02', 'FGTS', 'D', 'desp_pessoal'], ['3.2.1.03', 'HONORÁRIOS CONTÁBEIS', 'D', 'desp_administrativas'], ['3.2.1.04', 'ALUGUÉIS E CONDOMÍNIOS', 'D', 'desp_administrativas'], ['3.2.1.05', 'DEPRECIAÇÕES E AMORTIZAÇÕES', 'D', 'desp_administrativas'], ['3.2.1.06', 'VENDAS E MARKETING DIGITAL', 'D', 'desp_comerciais'],
    ['3.2.2', 'DESPESAS COM VENDAS'], ['3.2.2.01', 'COMISSÕES SOBRE VENDAS', 'D', 'desp_comerciais'], ['3.2.2.02', 'FRETES E CARRETOS', 'D', 'desp_comerciais'], ['3.2.2.03', 'PROPAGANDA', 'D', 'desp_comerciais'],
    ['3.2.3', 'DESPESAS TRIBUTÁRIAS'], ['3.2.3.01', 'IPTU', 'D', 'desp_tributarias'], ['3.2.3.02', 'ICMS DIFERENCIAL DE ALÍQUOTA', 'D', 'desp_tributarias'], ['3.2.4', 'DESPESAS FINANCEIRAS'], ['3.2.4.01', 'JUROS PASSIVOS', 'D', 'desp_financeiras'], ['3.2.4.02', 'DESCONTOS CONCEDIDOS', 'D', 'desp_financeiras'], ['3.2.4.03', 'TARIFAS BANCÁRIAS', 'D', 'desp_financeiras'],
    ['3.3', 'PROVISÃO PARA IRPJ E CSLL'], ['3.3.1.01', 'PROVISÃO PARA CONTRIBUIÇÃO SOCIAL', 'D', 'csll'], ['3.3.1.02', 'PROVISÃO PARA IMPOSTO DE RENDA', 'D', 'irpj'],
    ['4', 'CONTAS DE RESULTADO - RECEITAS'], ['4.1', 'RECEITA OPERACIONAL'], ['4.1.1', 'RECEITA BRUTA DE VENDAS'], ['4.1.1.01', 'VENDAS DE PRODUTOS À VISTA', 'C', 'rec_produtos'], ['4.1.1.02', 'VENDAS DE PRODUTOS A PRAZO', 'C', 'rec_produtos'], ['4.1.1.03', 'REVENDA DE MERCADORIAS', 'C', 'rec_mercadorias'], ['4.1.1.04', 'SERVIÇOS PRESTADOS', 'C', 'rec_servicos'],
    ['4.1.2', '(-) DEDUÇÕES DA RECEITA BRUTA'], ['4.1.2.01', '(-) ICMS S/ VENDAS', 'D', 'ded_icms'], ['4.1.2.02', '(-) PIS S/ FATURAMENTO', 'D', 'ded_pis'], ['4.1.2.03', '(-) COFINS S/ FATURAMENTO', 'D', 'ded_cofins'], ['4.1.2.04', '(-) ISSQN', 'D', 'ded_iss'], ['4.1.2.05', '(-) DEVOLUÇÕES DE VENDAS', 'D', 'rec_produtos'], ['4.1.2.06', '(-) SIMPLES NACIONAL', 'D', 'ded_icms'], ['4.1.2.07', '(-) IPI', 'D', 'rec_produtos'], ['4.1.2.08', '(-) DIFAL', 'D', 'ded_difal'],
    ['4.2', 'RECEITAS FINANCEIRAS'], ['4.2.1.01', 'DESCONTOS OBTIDOS', 'C', 'rec_financeiras'], ['4.2.1.02', 'RENDIMENTO DE APLICAÇÃO FINANCEIRA', 'C', 'rec_financeiras'], ['4.3', 'OUTRAS RECEITAS OPERACIONAIS'], ['4.3.1.01', 'RECUPERAÇÃO DE DESPESAS', 'C', 'outras_receitas'], ['4.3.1.02', 'GANHO NA VENDA DE IMOBILIZADO', 'C', 'outras_receitas'], ['4.3.1.03', 'ALUGUÉIS DE IMÓVEIS', 'C', 'outras_receitas'],
    ['5', 'CONTAS DE APURAÇÃO'], ['5.1.01', 'APURAÇÃO DO RESULTADO DO EXERCÍCIO', 'D', 'fora'],
];
const LOOSE = [
    ['VENDA DE PRODUTOS', 'C', 'rec_produtos'], ['RECEITA DE SERVIÇOS', 'C', 'rec_servicos'], ['ICMS', 'D', 'ded_icms'], ['CMV', 'D', 'custo_vendas'], ['COMPRA DE MERCADORIAS', 'D', 'custo_vendas'], ['SALÁRIOS', 'D', 'desp_pessoal'], ['COMISSÕES DE VENDEDORES', 'D', 'desp_comerciais'], ['TARIFA BANCÁRIA', 'D', 'desp_financeiras'], ['ALUGUEL', 'D', 'desp_administrativas'], ['RENDIMENTOS', 'C', 'rec_financeiras'], ['BANCO DO BAIRRO', 'D', 'fora'], ['FORNECEDORES', 'C', 'fora'], ['IRPJ', 'D', 'irpj'], ['CSLL', 'D', 'csll'], ['COISAS', 'D', null], ['DESCONTOS OBTIDOS', 'C', 'rec_financeiras'],
];
const checkNames = (rows) => {
    const r = read(rows.map(([code, name, side], i) => `${i + 1};${code};${name};0;${side === 'D' ? '100,00' : '0'};${side === 'C' ? '100,00' : '0'};0`));
    const expected = rows.filter((x) => x[2]);
    assert.deepEqual(expected.map(([, name]) => [name, lineOfAccount(r, name)]), expected.map(([, name, , line]) => [name, line]));
};

test('balancete: plano de escritório de contabilidade, conta por conta', () => checkNames(OFFICE));
test('balancete: arquivo só com as contas, sem os grupos', () => checkNames(LOOSE.map((x, i) => [`${(i % 5) + 1}.${i + 1}.01`, ...x])));

test('balancete: período de vários meses escrito sem os dias também é recusado', () => {
    const rows = plan({ receita: '3', custo: '4', despesa: '5' });
    for (const period of ['Período: 01/2026 a 03/2026', 'Período: janeiro a março de 2026', 'Competência: jan/2026 a mar/2026', 'Referência: Janeiro/2026 até Março/2026', 'Período: 1º trimestre de 2026']) {
        assert.throws(() => read(rows, { period }), /um balancete para cada mês/, period);
    }
    for (const period of ['Período: 03/2026', 'Período: março/2026', 'Competência: mar/2026', 'Período de 01/03/2026 até 31/03/2026', 'Mês: 03/2026 a 03/2026']) {
        const r = read(rows, { period });
        assert.deepEqual([r.mes, r.mes_certo], ['2026-03', true], period);
    }
});

test('balancete: com vários pares de débito e crédito, vale o do movimento', () => {
    const rows = ['3;RECEITAS;0;900.000,00;0;50.000,00;0;950.000,00', '3.1;VENDA DE PRODUTOS;0;900.000,00;0;50.000,00;0;950.000,00', '4;DESPESAS;200.000,00;0;8.000,00;0;208.000,00;0', '4.1;SALÁRIOS;200.000,00;0;8.000,00;0;208.000,00;0'];
    const names = 'Conta;Nome;Débito;Crédito;Débito;Crédito;Débito;Crédito';
    const ok = read(rows, { head: `;;Saldo Anterior;;Movimento;;Saldo Atual;\n${names}` });
    assert.deepEqual(balancete.resolve(ok).columns, { revenue_product: 50000, expenses_total: 8000 });
    const inline = read(rows, { head: 'Conta;Nome;Saldo Ant. Débito;Saldo Ant. Crédito;Mov. Débito;Mov. Crédito;Saldo Débito;Saldo Crédito' });
    assert.deepEqual(balancete.resolve(inline).columns, { revenue_product: 50000, expenses_total: 8000 });
    assert.throws(() => read(rows, { head: names }), /mais de uma coluna de débito/);
});

test('balancete: .xls que por dentro é página HTML ou texto', () => {
    const rows = plan({ receita: '3', custo: '4', despesa: '5' }).map((l) => l.split(';'));
    const all = [['Empresa'], ['Período: 01/03/2026 a 31/03/2026'], ['Código', 'Classificação', 'Descrição', 'Saldo Anterior', 'Débito', 'Crédito', 'Saldo Atual'], ...rows];
    const html = `<html><head><meta charset="utf-8"></head><body><table>${all.map((r) => `<tr>${r.map((c) => `<td>${c}</td>`).join('')}</tr>`).join('')}</table></body></html>`;
    const tabs = all.map((r) => r.join('\t')).join('\n');
    for (const [name, content] of [['html', html], ['html latin1', Buffer.from(html.replace('utf-8', 'iso-8859-1'), 'latin1')], ['tab', tabs], ['tab latin1', Buffer.from(tabs, 'latin1')]]) {
        const r = balancete.read(Buffer.from(content), 'balancete.xls');
        assert.equal(r.mes, '2026-03', name);
        const { columns } = balancete.resolve(r);
        near(columns.revenue_resale, 98000, name);
        near(columns.expenses_total, 14500, name);
        near(columns.revenue_other, 2000, name);
    }
});

test('balancete: conta deixada de fora só pelo nome aparece para conferir', () => {
    const r = read(['1;3.1;VENDA DE PRODUTOS;0;0;1.000,00;0', '2;4.1;SALÁRIOS;0;300,00;0;0', '3;4.2;BANCO X TARIFAS;0;40,00;0;0']);
    const bank = r.contas.find((c) => c.nome === 'BANCO X TARIFAS');
    assert.deepEqual([bank.linha, bank.conferir], ['fora', true]);
    assert.ok(bank.nota);
    // Dentro do ativo não há dúvida: não enche a lista de conferir.
    const full = read(plan({ receita: '3', custo: '4', despesa: '5' }));
    assert.equal(full.contas.some((c) => c.linha === 'fora' && c.conferir), false);
    // "Encerramento" no nome de uma despesa não a tira do resultado.
    const inside = read(['1;4;DESPESAS;0;0;0;0', '2;4.1;TAXA DE ENCERRAMENTO DE CONTRATO;0;70,00;0;0', '3;5;CONTAS DE APURAÇÃO;0;0;0;0', '4;5.1;APURAÇÃO DO RESULTADO;0;70,00;0;0']);
    assert.equal(balancete.resolve(inside).columns.expenses_total, 70);
    assert.equal(lineOfAccount(inside, 'APURAÇÃO DO RESULTADO'), 'fora');
});

/**
 * Relatório salvo em Excel, como os sistemas de escritório fazem: colunas vazias
 * no meio, o nome da conta anda uma coluna a cada nível, várias contas com a
 * mesma classificação, saldo com "d" ou "c", quebra de página e resumo no fim.
 */
const REPORT = [
    [1, '1', 'ATIVO', 120000, 100000], [2, '1.1', 'CIRCULANTE', 120000, 100000], [3, '1.1.01', 'DEPÓSITOS BANCÁRIOS', 120000, 100000],
    [10, '1.1.01.001', 'Banco Um S/A', 70000, 60000, 'fora'], [11, '1.1.01.001', 'Banco Dois S/A', 50000, 40000, 'fora'],
    [200, '2', 'PASSIVO', 30000, 45000], [210, '2.1', 'FORNECEDORES', 25000, 45000], [212, '2.1.01.001', 'Fornecedor A Ltda', 25000, 45000, 'fora'],
    [220, '2.2', 'EMPRÉSTIMOS E FINANCIAMENTOS', 5000, 0], [222, '2.2.01.001', 'Capital de giro Banco Um', 5000, 0, 'capital'],
    [300, '3', 'CUSTOS E DESPESAS', 54500, 500], [301, '3.1', 'CUSTO DAS MERCADORIAS', 30000, 500],
    [304, '3.1.01.001', 'Compras de mercadorias a prazo', 30000, 0, 'custo_vendas'], [305, '3.1.01.001', '(-) Devolução de compras', 0, 500, 'custo_vendas'],
    [310, '3.2', 'DESPESAS OPERACIONAIS', 24500, 0], [320, '3.2.01', 'DESPESAS COM PESSOAL', 18000, 0], [322, '3.2.01.001', 'Salários e ordenados', 15000, 0, 'desp_pessoal'], [323, '3.2.01.001', 'INSS', 3000, 0, 'desp_pessoal'],
    [325, '3.2.02', 'DESPESAS GERAIS', 6500, 0], [326, '3.2.02.001', 'Aluguéis de imóveis', 6000, 0, 'desp_administrativas'], [332, '3.2.02.001', 'Tarifas bancárias', 500, 0, 'desp_financeiras'],
    [400, '4', 'RECEITAS', 14000, 73000], [402, '4.1', 'RECEITA BRUTA DE VENDAS', 0, 73000], [404, '4.1.01.001', 'Vendas a vista', 0, 23000, 'rec_produtos'], [405, '4.1.01.001', 'Vendas de mercadorias a prazo', 0, 50000, 'rec_mercadorias'],
    [410, '4.2', '(-) DEDUÇÕES DA RECEITA BRUTA', 14000, 0], [412, '4.2.01.001', '(-) ICMS', 14000, 0, 'ded_icms'],
];
const report = ({ steps = true, shift = 0, text = true, bookType = 'biff8', close = '' } = {}) => {
    const br = (v) => v.toLocaleString('pt-BR', { minimumFractionDigits: 2 });
    const rows = [];
    const put = (cells) => { const r = []; for (const [k, v] of Object.entries(cells)) r[XLSX.utils.decode_col(k)] = v; rows.push(r); };
    const top = () => {
        put({ A: 'Empresa:', G: 'EMPRESA EXEMPLO LTDA', AG: 'Folha:', AK: '0001' }); put({ A: 'CNPJ:', G: '11.222.333/0001-81' }); put({ A: 'Período:', G: '01/03/2026 - 31/03/2026' });
        put({}); put({ P: 'BALANCETE' }); put({});
        put({ B: 'Código', E: 'Classificação', I: 'Descrição da conta', W: 'Saldo Anterior', AB: 'Débito', AE: 'Crédito', AK: 'Saldo Atual' });
    };
    const col = (k, by) => XLSX.utils.encode_col(XLSX.utils.decode_col(k) + by);
    top();
    REPORT.forEach(([id, code, name, debit, credit], i) => {
        if (i === 14) { put({ A: 'Sistema licenciado para ESCRITÓRIO EXEMPLO' }); top(); }
        const level = code.split('.').length - 1;
        const result = /^[34]/.test(code);
        const [d, c] = close && result ? [Math.max(debit, credit), Math.max(debit, credit)] : [debit, credit];
        const value = (v) => (text ? br(v) : v);
        const saldo = (v) => `${br(Math.abs(v))}${v >= 0 ? 'd' : 'c'}`;
        put({ B: id, E: code, [col('I', steps ? level : 0)]: name, [col('W', shift)]: result ? '0,00' : `${br(1000)}d`, [col('AB', shift)]: value(d), [col('AE', shift)]: value(c), [col('AK', shift)]: close && result ? '0,00' : saldo((result ? 0 : 1000) + d - c) });
    });
    put({ A: 'RESUMO DO BALANCETE' }); put({ I: 'RECEITAS', AB: br(14000), AE: br(73000) });
    const book = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(book, XLSX.utils.aoa_to_sheet(rows), 'Balancete');
    return XLSX.write(book, { type: 'buffer', bookType });
};

test('balancete: relatório de escritório salvo em Excel', () => {
    const expected = REPORT.filter((x) => x[5]).map(([, , name, debit, credit, line]) => [name, debit, credit, line]);
    for (const options of [{}, { text: false }, { steps: false }, { bookType: 'xlsx' }, { shift: 1 }, { shift: -1 }]) {
        const r = balancete.read(report(options), 'balancete.xls');
        const label = JSON.stringify(options);
        assert.deepEqual([r.mes, r.mes_certo, r.avisos, r.confere], ['2026-03', true, [], true], label);
        const byName = new Map(r.contas.map((c) => [c.nome, [c.nome, c.debito, c.credito, c.linha]]));
        assert.equal(r.contas.length, expected.length, label);
        assert.deepEqual(expected.map(([name]) => byName.get(name)), expected, label);
    }
});

test('balancete: mês com zeramento é recusado com o motivo certo', () => {
    assert.throws(() => balancete.read(report({ close: 'mês' }), 'balancete.xls'), /zerad/);
});

test('balancete: CSV com o código e o nome na mesma célula, quebra de página e grupos marcados com S', () => {
    const top = ['0080  EMPRESA EXEMPLO LTDA   05/04/2026 10:12 Pág:0001;;;;;;;', 'Período: 01/03/2026 a 31/03/2026;;;;;;;', '', 'Conta;S;Classificação;Saldo Ant.;;Débito;Crédito;Saldo', '____;;;;;;;'];
    const rows = [
        ...top, '1;S;1  ATIVO;10,00;;60.000,00;26.700,00;33.310,00', ';;;;;;;', '7;;1.1.01.002.001  Banco do Bairro;10,00;;60.000,00;26.700,00;33.310,00',
        '14;S;3  RECEITAS;0;;7.000,00;60.000,00;-53.000,00', '16;S;3.1.01  VENDAS DE PRODUTOS;0;;0;60.000,00;-60.000,00', '17;;3.1.01.001  Venda de Produtos Fabricados;0;;0;60.000,00;-60.000,00', '20;S;3.2.01  DEDUÇÕES DA RECEITA;0;;7.000,00;0;7.000,00', '21;;3.2.01.001  ICMS sobre Vendas;0;;7.000,00;0;7.000,00',
        ...top, '30;S;4  CUSTOS E DESPESAS;0;;19.900,00;200,00;19.700,00', '32;;4.1.01.001  Custo dos Produtos Vendidos;0;;15.000,00;0;15.000,00', '34;S;4.2.02  DESPESAS ADMINISTRATIVAS;0;;4.900,00;200,00;4.700,00', '35;;4.2.02.001  Salários e Ordenados;0;;3.700,00;0;3.700,00', '36;;4.2.02.002  Energia Elétrica;0;;1.200,00;200,00;1.000,00',
    ];
    const r = balancete.read(Buffer.from(rows.join('\r\n'), 'latin1'), 'balancete.csv');
    assert.deepEqual([r.mes, r.mes_certo, r.avisos], ['2026-03', true, []]);
    assert.deepEqual(balancete.resolve(r).columns, { revenue_product: 60000, tax_icms: 7000, purchases_total: 15000, expenses_total: 4700 });
});
