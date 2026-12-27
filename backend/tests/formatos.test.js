'use strict';

/**
 * Um arquivo de exemplo por sistema contábil, montado a partir dos guias públicos
 * de exportação. Todos têm a mesma empresa e o mesmo mês: o resultado precisa sair
 * igual em qualquer um. Não substitui testar com uma exportação de verdade.
 */

const test = require('node:test');
const assert = require('node:assert/strict');
const XLSX = require('xlsx');
const balancete = require('../services/import/balancete');

// código, nome, saldo anterior (débito +, crédito −), débito, crédito, linha esperada
const ACCOUNTS = [
    ['1', 'ATIVO', 120000, 95000, 88000], ['1.1', 'ATIVO CIRCULANTE', 120000, 95000, 88000],
    ['1.1.01', 'Caixa e bancos', 40000, 70000, 60000, 'fora'], ['1.1.02', 'Clientes', 80000, 25000, 28000, 'fora'],
    ['2', 'PASSIVO', -120000, 30000, 24000], ['2.1', 'PASSIVO CIRCULANTE', -120000, 30000, 24000], ['2.1.01', 'Fornecedores', -120000, 30000, 24000, 'fora'],
    ['3', 'RECEITAS', -300000, 9550, 65000], ['3.1', 'RECEITA BRUTA', -330000, 0, 65000],
    ['3.1.01', 'Venda de mercadorias', -330000, 0, 65000, 'rec_mercadorias'],
    ['3.2', 'DEDUÇÕES DA RECEITA', 30000, 9550, 0],
    ['3.2.01', 'ICMS sobre vendas', 24000, 7175, 0, 'ded_icms'], ['3.2.02', 'PIS sobre vendas', 1000, 425, 0, 'ded_pis'], ['3.2.03', 'COFINS sobre vendas', 5000, 1950, 0, 'ded_cofins'],
    ['4', 'CUSTOS E DESPESAS', 300000, 42450, 0], ['4.1', 'CUSTO DAS VENDAS', 200000, 28000, 0],
    ['4.1.01', 'Custo das mercadorias vendidas', 200000, 28000, 0, 'custo_vendas'],
    ['4.2', 'DESPESAS OPERACIONAIS', 100000, 14450, 0],
    ['4.2.01', 'Salários e ordenados', 70000, 9800, 0, 'desp_pessoal'], ['4.2.02', 'Aluguel do prédio', 28000, 4200, 0, 'desp_administrativas'], ['4.2.03', 'Tarifas bancárias', 2000, 450, 0, 'desp_financeiras'],
];
const EXPECTED = ACCOUNTS.filter((a) => a[5]).map(([, name, , d, c, line]) => [name, d, c, line]);
const br = (v) => Math.abs(v).toLocaleString('pt-BR', { minimumFractionDigits: 2 });
const dc = (v, sep = '') => `${br(v)}${v === 0 ? '' : sep + (v > 0 ? 'D' : 'C')}`;
const end = ([, , previous, debit, credit]) => previous + debit - credit;

const csv = (rows, sep = ';') => Buffer.from(rows.map((r) => r.map((c) => (String(c).includes(sep) ? `"${c}"` : c)).join(sep)).join('\r\n'), 'latin1');
const excel = (rows, bookType = 'xlsx') => {
    const book = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(book, XLSX.utils.aoa_to_sheet(rows), 'Plan1');
    return XLSX.write(book, { type: 'buffer', bookType });
};
/** Célula por letra de coluna, como nas planilhas com colunas mescladas. */
const cells = (map) => { const r = []; for (const [k, v] of Object.entries(map)) r[XLSX.utils.decode_col(k)] = v; return r; };

function check(name, buffer, file, { month = '2026-11', sure = true, cnpj = null } = {}) {
    const r = balancete.read(buffer, file);
    assert.deepEqual(r.contas.map((c) => [c.nome, c.debito, c.credito, c.linha]).sort(), [...EXPECTED].sort(), name);
    assert.deepEqual([r.mes, r.mes_certo, r.cnpj], [month, sure, cnpj], `${name}: mês e CNPJ`);
    assert.deepEqual(r.avisos, [], `${name}: sem avisos`);
    return r;
}

const TOP = [['EMPRESA EXEMPLO LTDA'], ['CNPJ: 11.222.333/0001-81'], ['Balancete de 01/11/2026 a 30/11/2026'], []];
const CNPJ = '11.222.333/0001-81';

test('modelo Nucont: código, classificação, descrição e saldos com d ou c', () => {
    const rows = [...TOP, ['Código', 'Classificação', 'Descrição da conta', 'Saldo Anterior', 'Débito', 'Crédito', 'Saldo Atual'],
        ...ACCOUNTS.map((a, i) => [100 + i, a[0], a[1], dc(a[2]).toLowerCase(), br(a[3]), br(a[4]), dc(end(a)).toLowerCase()])];
    check('Excel', excel(rows), 'balancete.xlsx', { cnpj: CNPJ });
    check('CSV', csv(rows), 'balancete.csv', { cnpj: CNPJ });
});

test('SCI Único: raiz "1" com filhas "01.1", saldos sem sinal, CNPJ de terceiros na coluna Participante', () => {
    const code = (c) => (c.includes('.') ? c.split('.').map((p, i) => (i === 0 ? p.padStart(2, '0') : p)).join('.') : c);
    const rows = [['Conta', 'Classificação', 'Tipo', 'Nome da conta contábil', 'Participante', 'Saldo anterior', 'Débito', 'Crédito', 'Saldo atual'], [],
        ...ACCOUNTS.map((a, i) => [i + 1, code(a[0]), a[5] ? 'C' : 'T', a[1], a[1] === 'Fornecedores' ? '99.888.777/0001-66' : '', br(a[2]), br(a[3]), br(a[4]), br(end(a))])];
    check('CSV com vírgula', csv(rows, ','), 'exemplo 2026-11.csv', { sure: false });
});

test('Netspeed: valores deslocados dos títulos, linhas em branco e saldo com D ou C', () => {
    const top = [cells({ H: 'B A L A N C E T E' }), cells({ B: 'EMPRESA EXEMPLO LTDA' }), cells({ B: `CNPJ / CEI : ${CNPJ}` }), cells({ B: 'Período Movimento: NOVEMBRO/2026 a NOVEMBRO/2026' }), []];
    const body = (map) => ACCOUNTS.flatMap((a) => [cells({ B: a[0], E: a[1], ...map(a) }), []]);
    const values = (a) => ({ N: dc(a[2], ' '), R: br(a[3]), U: br(a[4]), Y: dc(end(a), ' ') });
    // O débito cai embaixo do título "Créditos": só a ordem das colunas diz o que é cada uma.
    const head = { B: 'Classificador', E: 'Descrição da Conta', L: 'Saldo Anterior', O: 'Débitos', R: 'Créditos', W: 'Saldo Atual' };
    check('com os quatro títulos', excel([...top, cells(head), ...body(values)]), 'netspeed.xlsx', { cnpj: CNPJ });
    const { W: _w, ...three } = head;
    check('sem o título do saldo atual', excel([...top, cells(three), ...body(values)], 'biff8'), 'netspeed.xls', { cnpj: CNPJ });
});

test('Nasajon: as colunas do movimento se chamam "Saldo Débito" e "Saldo Crédito"', () => {
    const head = ['Conta com Máscara', 'Nome da Conta', 'Saldo Anterior', 'Saldo Débito', 'Saldo Crédito', 'Saldo Atual'];
    const line = (a) => [a[0], a[1], a[2], a[3], a[4], end(a)];
    check('Excel', excel([head, ...ACCOUNTS.map(line)]), 'verificacao 11-2026.xlsx', { sure: false });
    // Sem os saldos dos dois lados, "Saldo Débito" é saldo mesmo: não dá para usar.
    assert.throws(() => balancete.read(excel([['Conta', 'Nome da Conta', 'Saldo Débito', 'Saldo Crédito'], ...ACCOUNTS.map((a) => [a[0], a[1], a[3], a[4]])]), 'x.xlsx'), /débito e crédito/);
    // Com os números fora do lugar, recusa em vez de gravar errado.
    for (const order of [(a) => [a[3], a[4], a[2], end(a)], (a) => [a[2], a[4], a[3], end(a)]]) {
        assert.throws(() => balancete.read(excel([head, ...ACCOUNTS.map((a) => [a[0], a[1], ...order(a)])]), 'x.xlsx'), /não fecham entre si/);
    }
});

test('Alterdata, Contmatic, Sage, Cordilheira e Mastermaq: balancete analítico salvo em Excel', () => {
    const rows = [cells({ A: 'EMPRESA EXEMPLO LTDA', J: 'Página 1' }), cells({ A: CNPJ }), cells({ A: 'BALANCETE DE VERIFICAÇÃO', J: 'Emissão: 05/12/2026' }), cells({ A: 'Período: 11/2026' }), [],
        cells({ A: 'Conta', B: 'Descrição', F: 'Saldo Anterior', G: 'D/C', H: 'Débito', I: 'Crédito', J: 'Saldo Atual', K: 'D/C' }),
        ...ACCOUNTS.map((a) => cells({ A: a[0], B: a[1], F: Math.abs(a[2]), G: a[2] < 0 ? 'C' : 'D', H: a[3], I: a[4], J: Math.abs(end(a)), K: end(a) < 0 ? 'C' : 'D' }))];
    check('xls', excel(rows, 'biff8'), 'balancete.xls', { cnpj: CNPJ });
    const html = `<html><table>${rows.map((r) => `<tr>${Array.from(r, (c) => `<td>${typeof c === 'number' ? br(c) : c ?? ''}</td>`).join('')}</tr>`).join('')}</table></html>`;
    check('página salva como .xls', Buffer.from(html, 'latin1'), 'balancete.xls', { cnpj: CNPJ });
});

test('WK Radar: código da conta, classificação e saldos com sinal, sem o nome da coluna de descrição', () => {
    const rows = [['Balancete com Débito Crédito e Saldo'], [`EMPRESA EXEMPLO LTDA - ${CNPJ}`], ['Mês: Novembro de 2026'], [],
        ['Código da Conta', 'Classificação', '', 'Saldo Anterior', 'Débitos', 'Créditos', 'Saldo Atual'],
        ...ACCOUNTS.map((a, i) => [1000 + i, a[0], a[1], a[2].toFixed(2).replace('.', ','), br(a[3]), br(a[4]), end(a).toFixed(2).replace('.', ',')])];
    check('CSV', csv(rows), 'radar.csv', { cnpj: CNPJ });
});

test('Questor: débito e crédito em CSV, com o código reduzido antes da classificação', () => {
    const rows = [...TOP, ['Conta', 'Classificação', 'T', 'Descrição', 'Saldo Anterior', 'Débito', 'Crédito', 'Saldo'],
        ...ACCOUNTS.map((a, i) => [i + 1, a[0], a[5] ? 'A' : 'S', a[1], dc(a[2], ' '), br(a[3]), br(a[4]), dc(end(a), ' ')])];
    check('CSV', csv(rows), 'questor.csv', { cnpj: CNPJ });
});

test('texto sem títulos: só vale quando a conta do saldo fecha', () => {
    const line = (a) => [a[0], a[1], dc(a[2]), br(a[3]), br(a[4]), dc(end(a))];
    check('separado por tabulação', csv(ACCOUNTS.map(line), '\t'), 'exemplo_112026.txt', { sure: false });
    check('crédito antes do débito', csv(ACCOUNTS.map(line).map(([c, n, p, d, k, b]) => [c, n, p, k, d, b]), '\t'), 'exemplo_112026.txt', { sure: false });
    const refuse = (rows) => assert.throws(() => balancete.read(csv(rows, '\t'), 'exemplo_112026.txt'), (e) => e.status === 400);
    refuse(ACCOUNTS.map(line).map(([c, n, p, d, k, b]) => [c, n, p, d, b, k]));
    refuse(ACCOUNTS.filter((a) => /^[34]/.test(a[0])).map(line)); // sem o Ativo, não dá para saber o lado
});
