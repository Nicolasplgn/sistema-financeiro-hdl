'use strict';

/**
 * Planilha → linhas, com limites. Um arquivo de poucos KB pode dizer que tem um
 * milhão de linhas, ou virar gigabytes ao descompactar: aqui ele é recusado
 * antes de ocupar a memória.
 */

const zlib = require('zlib');
const XLSX = require('xlsx');
const { HttpError } = require('../../lib/http');

const LIMITS = { rows: 50000, cols: 256, cells: 1500000, bytes: 120 * 1024 * 1024, text: 1000 };

const tooBig = () => { throw new HttpError(400, 'Esta planilha é grande demais. Deixe só a aba do relatório, sem colunas e linhas a mais, e tente de novo.'); };
const notExcel = () => { throw new HttpError(400, 'Este arquivo não é um Excel. Salve em .xlsx, .xls ou .csv e tente de novo.'); };

const isZip = (buffer) => buffer.subarray(0, 2).toString('latin1') === 'PK';
const isExcel = (buffer) => isZip(buffer) || buffer.subarray(0, 2).toString('hex') === 'd0cf';

/** Descompacta contando os bytes de verdade: o tamanho escrito no arquivo pode mentir. */
function assertZipSize(buffer, limit = LIMITS.bytes) {
    const end = buffer.lastIndexOf(Buffer.from([0x50, 0x4b, 0x05, 0x06]));
    if (end < 0 || end + 20 > buffer.length) notExcel();
    let at = buffer.readUInt32LE(end + 16);
    let left = limit;
    let workbook = false;
    while (at + 46 <= buffer.length && buffer.readUInt32LE(at) === 0x02014b50) {
        const method = buffer.readUInt16LE(at + 10);
        const [nameSize, extraSize, commentSize] = [28, 30, 32].map((k) => buffer.readUInt16LE(at + k));
        const local = buffer.readUInt32LE(at + 42);
        workbook ||= /^[\\/]?xl[\\/]/i.test(buffer.toString('latin1', at + 46, at + 46 + nameSize));
        if (local + 30 > buffer.length) notExcel();
        const start = local + 30 + buffer.readUInt16LE(local + 26) + buffer.readUInt16LE(local + 28);
        if (method === 8) {
            try { left -= zlib.inflateRawSync(buffer.subarray(start), { maxOutputLength: Math.max(1, left) }).length; } catch (e) {
                if (e.code === 'ERR_BUFFER_TOO_LARGE') tooBig();
                notExcel();
            }
        } else left -= buffer.readUInt32LE(at + 20);
        if (left <= 0) tooBig();
        at += 46 + nameSize + extraSize + commentSize;
    }
    if (!workbook) notExcel();
}

/** Linhas da primeira aba. O tamanho vem das células que existem, não do que o arquivo declara. */
function rowsOfSheet(sheet, options) {
    if (!sheet) notExcel();
    const last = { r: -1, c: -1 };
    const first = sheet['!ref'] ? XLSX.utils.decode_range(sheet['!ref']).s : { r: 0, c: 0 };
    for (const key of Object.keys(sheet)) {
        if (key[0] === '!') continue;
        const { r, c } = XLSX.utils.decode_cell(key);
        if (r > last.r) last.r = r;
        if (c > last.c) last.c = c;
        if (r < first.r) first.r = r;
        if (c < first.c) first.c = c;
    }
    if (last.r < 0) return [];
    if (last.r >= LIMITS.rows || last.c >= LIMITS.cols || (last.r + 1) * (last.c + 1) > LIMITS.cells) tooBig();
    const rows = XLSX.utils.sheet_to_json(sheet, { header: 1, ...options, range: { s: first, e: last } });
    for (const row of rows) row.forEach((v, i) => { if (typeof v === 'string' && v.length > LIMITS.text) row[i] = v.slice(0, LIMITS.text); });
    return rows;
}

/**
 * @param input Buffer de um Excel, ou texto (página HTML ou XML salvos como .xls)
 * @param read opções de leitura da biblioteca
 * @param rows opções de conversão em linhas
 */
function sheetRows(input, { read = {}, rows = {} } = {}) {
    if (Buffer.isBuffer(input) && isZip(input)) assertZipSize(input);
    const book = XLSX.read(input, { type: Buffer.isBuffer(input) ? 'buffer' : 'string', ...read });
    return rowsOfSheet(book.Sheets[book.SheetNames[0]], rows);
}

/** Todas as abas de uma planilha preenchida: [{ nome, linhas }]. Data vira "AAAA-MM-DD". */
function sheets(buffer) {
    if (!isExcel(buffer)) notExcel();
    if (isZip(buffer)) assertZipSize(buffer);
    const book = XLSX.read(buffer, { type: 'buffer', cellDates: false });
    if (book.SheetNames.length > 20) tooBig();
    let cells = 0;
    return book.SheetNames.map((nome) => {
        const linhas = book.Sheets[nome]?.['!ref'] ? rowsOfSheet(book.Sheets[nome], { raw: true, defval: '' }) : [];
        cells += linhas.length * (linhas[0]?.length ?? 0);
        if (cells > LIMITS.cells) tooBig();
        return { nome, linhas };
    });
}

module.exports = { sheets, sheetRows, isExcel, assertZipSize, LIMITS };
