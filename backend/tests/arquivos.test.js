'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const zlib = require('zlib');
const XLSX = require('xlsx');
const { sheetRows, assertZipSize } = require('../services/import/sheet');
const { readFile } = require('../services/import/reader');
const balancete = require('../services/import/balancete');

/** ZIP com o tamanho declarado que se quiser. */
const zip = (files) => {
    const locals = [];
    const centrals = [];
    let at = 0;
    for (const { name, content, declared = content.length } of files) {
        const data = zlib.deflateRawSync(content);
        const local = Buffer.alloc(30); local.writeUInt32LE(0x04034b50, 0); local.writeUInt16LE(8, 8); local.writeUInt32LE(data.length, 18); local.writeUInt32LE(declared, 22); local.writeUInt16LE(name.length, 26);
        const central = Buffer.alloc(46); central.writeUInt32LE(0x02014b50, 0); central.writeUInt16LE(8, 10); central.writeUInt32LE(data.length, 20); central.writeUInt32LE(declared, 24); central.writeUInt16LE(name.length, 28); central.writeUInt32LE(at, 42);
        locals.push(local, Buffer.from(name), data);
        centrals.push(central, Buffer.from(name));
        at += 30 + name.length + data.length;
    }
    const index = Buffer.concat(centrals);
    const end = Buffer.alloc(22); end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(files.length, 8); end.writeUInt16LE(files.length, 10); end.writeUInt32LE(index.length, 12); end.writeUInt32LE(at, 16);
    return Buffer.concat([...locals, index, end]);
};

const excel = (sheet, bookType = 'xlsx') => {
    const book = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(book, sheet, 'Aba');
    return XLSX.write(book, { type: 'buffer', bookType });
};
/**
 * .xlsx escrito à mão, para as células e o tamanho declarado serem os que o
 * teste quer: a biblioteca, ao gravar, percorre o tamanho declarado inteiro.
 */
const rawExcel = (cells, declared) => {
    const files = {
        '[Content_Types].xml': '<?xml version="1.0"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/></Types>',
        '_rels/.rels': '<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="r1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>',
        'xl/workbook.xml': '<?xml version="1.0"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="Aba" sheetId="1" r:id="r1"/></sheets></workbook>',
        'xl/_rels/workbook.xml.rels': '<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="r1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/></Relationships>',
        'xl/worksheets/sheet1.xml': `<?xml version="1.0"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><dimension ref="${declared}"/><sheetData>${cells.map((ref) => `<row r="${ref.match(/\d+/)[0]}"><c r="${ref}" t="str"><v>x</v></c></row>`).join('')}</sheetData></worksheet>`,
    };
    return zip(Object.entries(files).map(([name, text]) => ({ name, content: Buffer.from(text) })));
};
const TABLE = [['Período: 01/03/2026 a 31/03/2026'], ['Código', 'Classificação', 'Descrição', 'Saldo Anterior', 'Débito', 'Crédito', 'Saldo Atual'], [1, '3', 'RECEITAS', 0, 0, 1000, 0], [2, '3.1', 'VENDA DE PRODUTOS', 0, 0, 1000, 0], [3, '4', 'DESPESAS', 0, 300, 0, 0], [4, '4.1', 'SALÁRIOS', 0, 300, 0, 0]];
const small = () => XLSX.utils.aoa_to_sheet(TABLE);

test('planilha: o tamanho declarado não ocupa memória, o de verdade tem limite', () => {
    // Colunas inteiras formatadas fazem o Excel declarar a planilha toda: é comum e tem de abrir.
    const rows = sheetRows(rawExcel(['A1', 'G6'], 'A1:XFD1048576'));
    assert.deepEqual([rows.length, rows[5].length, rows[5][6]], [6, 7, 'x']);
    for (const cells of [['A1', 'A900000'], ['A1', 'XFD2'], ['A1', 'IP49000']]) assert.throws(() => sheetRows(rawExcel(cells, 'A1:B2')), /grande demais/, cells[1]);
    for (const bookType of ['xlsx', 'biff8']) assert.equal(sheetRows(excel(small(), bookType)).length, TABLE.length, bookType);
});

test('planilha: compactada que vira gigabytes é recusada, mesmo mentindo o tamanho', () => {
    const zeros = Buffer.alloc(3 * 1024 * 1024);
    assert.throws(() => assertZipSize(zip([{ name: 'xl/workbook.xml', content: zeros, declared: 10 }]), 1024 * 1024), /grande demais/);
    assert.doesNotThrow(() => assertZipSize(zip([{ name: 'xl/workbook.xml', content: zeros, declared: 10 }]), 4 * 1024 * 1024));
    assert.throws(() => assertZipSize(zip([{ name: 'content.xml', content: Buffer.from('x') }])), /não é um Excel/);
    assert.throws(() => sheetRows(Buffer.from('PK qualquer coisa')), /não é um Excel/);
});

test('leitura separada: mesmo resultado, erro com a mesma mensagem e limite de tempo', async () => {
    const file = excel(small());
    assert.deepEqual(await readFile('contabil', file, 'b.xlsx'), [{ tipo: 'balancete', lucro_arquivo: null, ...balancete.read(file, 'b.xlsx') }]);
    await assert.rejects(readFile('contabil', Buffer.from('nada aqui'), 'b.csv'), (e) => e.status === 400 && /débito e crédito/.test(e.message));
    await assert.rejects(readFile('contabil', file, 'b.xlsx', { timeoutMs: 1 }), (e) => e.status === 400 && /pesado demais/.test(e.message));
    const csv = Buffer.from(';;;Conta;31/12/2025\nA;;;Receita de vendas;5.000,00\nA;;;Despesas gerais;(1.000,00)');
    const dre = await readFile('contabil', csv, 'x.csv');
    assert.deepEqual([dre[0].tipo, dre.length], ['dre', 1]);
    assert.deepEqual((await readFile('tabela', file, 'b.xlsx')).map((s) => s.linhas.length), [TABLE.length]);
    // Depois de uma leitura que falhou, a fila continua andando.
    assert.equal((await readFile('contabil', file, 'b.xlsx'))[0].mes, '2026-03');
});
