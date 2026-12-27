'use strict';

/** DRE pronta, do jeito que cada sistema exporta. Todos os arquivos são inventados. */

const test = require('node:test');
const assert = require('node:assert/strict');
const XLSX = require('xlsx');
const { read } = require('../services/import/file');
const { resolve, valueIn } = require('../services/import/balancete');
const { entryTotals } = require('../services/finance/totals');

const csv = (text, name = 'dre.csv') => read(Buffer.from(text), name);
const xlsx = (rows) => { const wb = XLSX.utils.book_new(); XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(rows), 'DRE'); return XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' }); };
const lines = (r) => Object.fromEntries(r.contas.map((c) => [c.nome, [c.linha, valueIn(c, c.linha)]]));
/** A prova de cada formato: o lucro que o sistema calcula é o que o arquivo diz. */
const profit = (r) => entryTotals(resolve(r).columns).lucro_liquido;
const proves = (r) => assert.equal(profit(r), r.lucro_arquivo);

test('meses lado a lado: um mês por leitura, sem somar o total e as contas dele', () => {
    const r = csv(`EMPRESA EXEMPLO LTDA;;;
CNPJ 11.222.333/0001-81;;;
DEMONSTRAÇÃO DO RESULTADO 2026;;;
Conta;Jan;Fev;Total
RECEITA BRUTA;1.000,00;2.000,00;3.000,00
Venda de mercadorias;900,00;1.800,00;2.700,00
Serviços prestados;100,00;200,00;300,00
(-) DEDUÇÕES;(150,00);(300,00);(450,00)
ICMS;(100,00);(200,00);(300,00)
PIS;(50,00);(100,00);(150,00)
(=) RECEITA LÍQUIDA;850,00;1.700,00;2.550,00
CMV;(400,00);(800,00);(1.200,00)
(=) LUCRO BRUTO;450,00;900,00;1.350,00
DESPESAS OPERACIONAIS;(300,00);(310,00);(610,00)
Salários;(200,00);(200,00);(400,00)
Aluguel;(100,00);(110,00);(210,00)
RESULTADO FINANCEIRO;(20,00);10,00;(10,00)
Juros pagos;(30,00);(5,00);(35,00)
Rendimentos de aplicação;10,00;15,00;25,00
LUCRO LÍQUIDO DO EXERCÍCIO;130,00;600,00;730,00`);
    assert.deepEqual(r.map((x) => [x.tipo, x.mes, x.mes_certo, x.cnpj]), [['dre', '2026-01', true, '11.222.333/0001-81'], ['dre', '2026-02', true, '11.222.333/0001-81']]);
    r.forEach(proves);
    assert.deepEqual(lines(r[0]), {
        'Venda de mercadorias': ['rec_mercadorias', 900], 'Serviços prestados': ['rec_servicos', 100], ICMS: ['ded_icms', 100], PIS: ['ded_pis', 50], CMV: ['custo_vendas', 400],
        'Salários': ['desp_pessoal', 200], Aluguel: ['desp_administrativas', 100], 'Juros pagos': ['desp_financeiras', 30], 'Rendimentos de aplicação': ['rec_financeiras', 10],
    });
});

test('em escada, com a conta numa coluna e o total do grupo na outra', () => {
    const [r] = csv(`DEMONSTRAÇÃO DO RESULTADO DO EXERCÍCIO EM 30/11/2026;;;;
;Descrição;;Saldo;Total
;RECEITA BRUTA;;;
;;VENDA DE MERCADORIAS;5.000,00;5.000,00
;DEDUÇÕES DA RECEITA BRUTA;;;
;;(-) ICMS;(600,00);
;;(-) DEVOLUÇÕES DE VENDAS;(100,00);(700,00)
;RECEITA LÍQUIDA;;;4.300,00
;CUSTO DAS VENDAS;;;
;;CUSTO DAS MERCADORIAS;(2.000,00);(2.000,00)
;LUCRO BRUTO;;;2.300,00
;DESPESAS OPERACIONAIS;;;
;DESPESAS COM PESSOAL;;;
;;SALÁRIOS;(700,00);
;;FGTS;(56,00);(756,00)
;DESPESAS ADMINISTRATIVAS;;;
;;OUTROS;(44,00);(44,00)
;LUCRO LÍQUIDO DO EXERCÍCIO;;;1.500,00`);
    proves(r);
    assert.equal(r.mes, '2026-11');
    assert.equal(r.mes_certo, false, 'só a data final: pode ser o ano inteiro');
    assert.deepEqual(lines(r)['(-) DEVOLUÇÕES DE VENDAS'], ['rec_mercadorias', -100]);
    assert.equal(lines(r).OUTROS[0], 'desp_administrativas', 'o nome não diz nada; o grupo diz');
});

test('com código e percentual: a diferença entre o grupo e as contas dele não some', () => {
    const [r] = csv(`DRE;;;
Período: 01/11/2026 a 30/11/2026;;;
Classificação;Descrição;Valor;AV%
3;RECEITAS;900,00;100%
3.1;VENDAS;1.000,00;111%
3.1.01;Revenda de mercadorias;1.000,00;111%
3.2;(-) DEDUÇÕES;-100,00;-11%
3.2.01;COFINS;-100,00;-11%
4;DESPESAS;-500,00;-55%
4.1;PESSOAL;-300,00;-33%
4.1.01;Folha;-300,00;-33%
4.2;GERAIS;-200,00;-22%
4.2.01;Energia;-150,00;-16%
RESULTADO DO PERÍODO;;400,00;44%`);
    proves(r);
    assert.deepEqual([r.mes, r.mes_certo], ['2026-11', true]);
    const gap = r.contas.find((c) => /diferença/.test(c.nome));
    assert.equal(valueIn(gap, gap.linha), 50);
    assert.equal(gap.conferir, true);
});

test('com recuo e com tudo escrito positivo', () => {
    const [recuo] = csv('DRE novembro de 2026,\nConta,Valor\nReceita,"1000,00"\n   Vendas,"1000,00"\nDespesas,"600,00"\n   Pessoal,"400,00"\n      Salários,"300,00"\n      Vale transporte,"100,00"\n   Administrativas,"200,00"\n      Água,"200,00"\nResultado,"400,00"');
    proves(recuo);
    assert.equal(recuo.contas.length, 4);
    const [plain] = csv('Conta;Valor\nReceita de vendas;1.000,50\nISS;10,00\nComissões;5,00\nMistério;7,00\nLucro líquido;978,50', 'dre 2026-05.csv');
    assert.equal(plain.mes, '2026-05');
    const odd = plain.contas.find((c) => c.nome === 'Mistério');
    assert.equal(odd.linha, null, 'nome estranho: pergunta');
    assert.deepEqual([valueIn(odd, 'desp_administrativas'), valueIn(odd, 'outras_receitas')], [7, 7], 'sem sinal no arquivo, vale o lugar escolhido');
    assert.equal(entryTotals(resolve(plain, { [odd.id]: 'desp_administrativas' }).columns).lucro_liquido, 978.5);
});

test('o sinal está só no nome: "(-) Estoque final" diminui o custo', () => {
    const [r] = csv('DRE;nov/26\nReceita de vendas;1.000,00\nCUSTO DAS MERCADORIAS VENDIDAS;500,00\nEstoque inicial;300,00\nCompras de mercadorias;400,00\n(-) Estoque final;200,00\nLUCRO BRUTO;500,00\nDESPESAS COMERCIAIS;80,00\nFornecedores;30,00\nOutros;50,00\nDESPESAS ADMINISTRATIVAS;70,00\nOutros;70,00\nLUCRO LÍQUIDO;350,00');
    proves(r);
    assert.deepEqual([r.mes, r.mes_certo], ['2026-11', true]);
    assert.deepEqual(r.contas.filter((c) => c.nome === 'Outros').map((c) => c.linha), ['desp_comerciais', 'desp_administrativas']);
});

test('dois anos lado a lado, trimestre e ano inteiro: usa a coluna certa e avisa', () => {
    const [years] = csv('DEMONSTRAÇÃO DO RESULTADO;;\n;2026;2025\nReceita bruta de serviços;1.000,00;800,00\nSimples Nacional;60,00;40,00\nDespesas administrativas;500,00;400,00\nLucro líquido;440,00;360,00');
    proves(years);
    assert.deepEqual([years.mes, years.mes_certo], ['2026-12', false]);
    assert.match(years.avisos.join(' '), /coluna de 2026.*soma 01\/2026 a 12\/2026/);
    const [quarter] = csv('DRE;;\nPeríodo de 01/01/2026 a 31/03/2026;;\nReceita de serviços;1.000,00\nISS;50,00\nHonorários;100,00\nResultado do período;850,00');
    proves(quarter);
    assert.equal(quarter.mes, '2026-03');
    assert.match(quarter.avisos[0], /exporte mês a mês/);
    const [old] = csv(';;;Conta;31/12/2025\nS;;;TOTAL;999\nA;;;Receita de vendas;5.000,00\nA;;;Despesas gerais;(1.000,00)', 'x.csv');
    assert.equal(old.mes, '2025-12');
    assert.equal(profit(old), 4000);
});

test('Excel com datas no título dos meses', () => {
    const day = (m) => Date.UTC(2026, m, 1) / 86400000 + 25569;
    const file = xlsx([['DRE 2026'], ['Conta', day(0), day(1), 'Total'], ['Venda de mercadorias', 45000, 46000, 91000], ['ICMS ou DAS do Simples', 10, 20, 30], ['Despesas com pessoal', 30, 40, 70], ['Lucro líquido', 44960, 45940, 90900]]);
    const r = read(file, 'x.xlsx');
    assert.deepEqual(r.map((x) => x.mes), ['2026-01', '2026-02']);
    r.forEach(proves);
});

test('prejuízo e resultado do mês sem movimento', () => {
    const r = csv('Conta;Jan/2026;Fev/2026;Mar/2026\nReceita de serviços;100,00;0,00;0,00\nSalários;(300,00);(50,00);0,00\nPREJUÍZO DO EXERCÍCIO;(200,00);(50,00);0,00');
    assert.deepEqual(r.map((x) => [x.mes, x.lucro_arquivo]), [['2026-01', -200], ['2026-02', -50]], 'março está vazio e fica de fora');
    r.forEach(proves);
});

test('recusa o que não dá para ler sem adivinhar', () => {
    const refuses = (text, re) => assert.throws(() => csv(text, 'x.csv'), (e) => e.status === 400 && re.test(e.message));
    refuses('Conta;Descrição;Saldo\n1;ATIVO;100,00\n1.1;Caixa;100,00\n2;PASSIVO;50,00\n3;RECEITAS;50,00', /só tem saldo/);
    refuses('DRE 2026;;\nConta;Loja A;Loja B\nReceita de vendas;100,00;200,00\nSalários;50,00;60,00\nAluguel;10,00;20,00\nLucro líquido;40,00;120,00', /mais de uma coluna de valores/);
    refuses('DRE;Jan;Jan;Fev\nReceita de vendas;100,00;200,00;1,00\nSalários;50,00;60,00;1,00', /mesmo mês/);
    refuses('DRE;Jan;Fev\nReceita de vendas;0,00;0,00', /sem valor/);
});
