'use strict';

/**
 * Leitor de balancete (CSV ou Excel) de qualquer plano de contas.
 *
 * Cada empresa numera as contas do seu jeito: o grupo 3 pode ser receita, custo
 * ou "contas de resultado". Por isso nada aqui depende do número. A natureza da
 * conta vem do NOME dos grupos acima dela; o nome da própria conta só escolhe a
 * linha dentro da natureza ("Comissões sobre vendas" dentro de Despesas é
 * despesa comercial, não venda). Sem grupo com nome, vale o nome da conta e o
 * lado do movimento. O que não der para saber fica sem linha: quem importa
 * escolhe, e nada é gravado antes disso.
 *
 * O valor do mês é o movimento, com sinal: receita = crédito − débito; custo,
 * despesa e imposto = débito − crédito. Devolução e estorno saem negativos.
 */

const { HttpError } = require('../../lib/http');
const { sheetRows, isExcel } = require('./sheet');
const { LINES, lineOf } = require('../finance/lines');
const { classifyExpense, classifyOtherRevenue, fixMojibake } = require('../dre/engine');
const { findCnpj } = require('../../lib/cnpj');

/** Conta que não entra no resultado (banco, clientes, estoque, encerramento). */
const OUT = 'fora';

const fail = (message) => { throw new HttpError(400, message); };
const clean = (v) => fixMojibake(String(v ?? '').replace(/\u00a0/g, ' ').replace(/^"|"$/g, ''));
const fold = (v) => clean(v).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toUpperCase();
const cents = (v) => Math.round(v * 100);

// ------------------------------------------------------------------ arquivo → linhas

/** Texto do arquivo: UTF-8 quando válido, senão Latin-1 (comum em exportações no Windows). */
const decodeText = (buffer) => {
    const utf8 = buffer.toString('utf8');
    const content = utf8.includes('\ufffd') ? buffer.toString('latin1') : utf8;
    return content.charCodeAt(0) === 0xfeff ? content.slice(1) : content;
};

function splitText(text) {
    const lines = text.split(/\r?\n/);
    const sample = lines.filter((l) => l.trim()).slice(0, 40).join('\n');
    const count = (ch) => sample.split(ch).length;
    const delimiter = count(';') > 1 && count(';') >= count('\t') ? ';' : count('\t') > 1 ? '\t' : ',';
    return lines.map((line) => {
        const cols = [];
        let current = '';
        let quoted = false;
        for (let i = 0; i < line.length; i++) {
            const ch = line[i];
            if (ch === '"') { if (quoted && line[i + 1] === '"') { current += '"'; i++; } else quoted = !quoted; }
            else if (ch === delimiter && !quoted) { cols.push(current); current = ''; }
            else current += ch;
        }
        cols.push(current);
        return cols;
    });
}

/**
 * O conteúdo diz o tipo, não a extensão: muito ".xls" é, por dentro, uma página
 * HTML ou texto. Nesses, os valores ficam como texto ("100,00"): deixar a
 * biblioteca converter leria no padrão americano e trocaria "3.1.01" por data.
 */
function rowsOf(buffer) {
    const rows = { defval: '', raw: true };
    if (isExcel(buffer)) return sheetRows(buffer, { rows });
    const content = decodeText(buffer);
    if (/<Workbook\b/.test(content)) return sheetRows(content, { rows });
    if (/<table\b/i.test(content)) return sheetRows(content, { read: { raw: true }, rows });
    return splitText(content);
}

/** "1.234,56" | "(1.234,56)" | "1.234,56 D" | "-5,00" | 12.5 → número; null se não for valor. */
function parseValue(raw) {
    if (typeof raw === 'number') return Number.isFinite(raw) ? raw : null;
    let s = clean(raw).replace(/R\$\s*/i, '');
    if (s === '-') return 0;
    if (s === '') return null;
    let sign = 1;
    if (/^\(.*\)$/.test(s)) { sign = -1; s = s.slice(1, -1).trim(); }
    s = s.replace(/\s*[DC]$/i, '');
    if (/^-|-$/.test(s)) { sign = -sign; s = s.replace(/^-|-$/g, '').trim(); }
    if (!/^\d[\d.,]*$/.test(s)) return null;
    const comma = s.lastIndexOf(',');
    const dot = s.lastIndexOf('.');
    if (comma >= 0 && dot >= 0) s = comma > dot ? s.replace(/\./g, '').replace(',', '.') : s.replace(/,/g, '');
    else if (comma >= 0) s = s.replace(',', '.');
    else if (/^\d{1,3}(\.\d{3})+$/.test(s)) s = s.replace(/\./g, '');
    const n = Number(s);
    return Number.isFinite(n) ? sign * n : null;
}

// ------------------------------------------------------------------ colunas

const CODE = /^\d+(?:[.\-/]\d+)*\.?$/;
const CODE_AND_NAME = /^(\d+(?:[.\-/]\d+)*)\.?\s+[-–]?\s*(\D.*)$/;
const DATE = /^\d{1,2}\/\d{1,2}\/\d{2,4}/; // só com barra: "1.1.01" é código de conta
const isCode = (v) => CODE.test(clean(v)) && !DATE.test(clean(v));
const isText = (v) => /[A-Za-zÀ-ú]{2}/.test(clean(v));

function findHeader(rows) {
    for (let i = 0; i < Math.min(rows.length, 80); i++) {
        const cells = Array.from(rows[i], (c) => (clean(c).length > 40 ? '' : fold(c)));
        const above = Array.from(rows[i - 1] ?? [], (c) => (clean(c).length > 40 ? '' : fold(c)));
        /** Pares lado a lado, fora os que são de saldo no próprio título ou no de cima. */
        const pairs = (a, b, kind) => cells.map((c, first) => ({ index: i, cells, first, second: cells.findIndex((x, k) => k > first && b.test(x)), kind }))
            .filter((x) => a.test(cells[x.first]) && x.second > 0 && !/SALDO/.test(cells[x.first]) && !/SALDO/.test(above[x.first] ?? ''));
        const found = [...pairs(/\bDEB(ITOS?)?\b/, /\bCRED(ITOS?)?\b/, 'debito-credito'), ...pairs(/\bENTRADAS?\b/, /\bSAIDAS?\b/, 'entrada-saida')];
        if (found.length === 0) {
            // "Saldo anterior, Saldo débito, Saldo crédito, Saldo atual": aí os do meio são o movimento.
            // Só entre os dois saldos, e `assertIdentity` ainda confere a conta: anterior + débito − crédito = atual.
            const at = (re) => cells.findIndex((c) => re.test(c));
            const [previous, debit, credit, current] = [/^SALDO.*(ANT|INICIAL)/, /^SALDO.*\bDEB(ITOS?)?\b/, /^SALDO.*\bCRED(ITOS?)?\b/, /^SALDO.*(ATUAL|FINAL)/].map(at);
            if (previous >= 0 && debit > previous && credit > debit && current > credit) return { index: i, cells, first: debit, second: credit, kind: 'debito-credito', mustFit: true };
            continue;
        }
        if (found.length === 1) return found[0];
        // Saldo anterior, movimento e saldo atual, cada um com débito e crédito: só o movimento serve.
        const title = (k) => { for (let c = k; c > 0; c--) if (above[c]) return above[c]; return ''; };
        const movement = found.filter((x) => /MOVIMENT|\bMOV\b|\bMES\b/.test(`${cells[x.first]} ${title(x.first)}`));
        if (movement.length === 1) return movement[0];
        fail('O arquivo tem mais de uma coluna de débito e crédito, e não dá para saber qual é a do mês. Exporte o balancete com saldo anterior, débito, crédito e saldo atual.');
    }
    return null;
}

/**
 * Em planilha com células mescladas, o título pode ficar numa coluna e os valores
 * na do lado. Só mexe quando a coluna do título está vazia; aí liga títulos e
 * colunas com números pela ordem, e apenas se a quantidade for a mesma.
 */
function alignValues(body, cells, titles, { code, name }) {
    const accounts = body.filter((r) => isCode(r[code]) || CODE_AND_NAME.test(clean(r[code])));
    const numeric = (i) => accounts.some((r) => clean(r[i]) !== '' && !isText(r[i]) && parseValue(r[i]) !== null);
    const same = (i) => i;
    if (titles.every(numeric)) return same;
    const width = Math.max(0, ...accounts.map((r) => r.length));
    const after = Math.max(code, ...(titles.every((t) => t > name) ? [name] : []));
    const found = [...Array(width).keys()].filter((i) => i > after && (titles.includes(i) || !cells[i]) && numeric(i));
    if (found.length !== titles.length || found.every((i) => titles.includes(i))) return same;
    const moved = new Map(titles.map((t, k) => [t, found[k]]));
    return (i) => moved.get(i) ?? i;
}

/** Em que coluna está cada coisa. O cabeçalho dá os valores; o código e o nome, o conteúdo confirma. */
function findColumns(rows) {
    const header = findHeader(rows);
    if (!header) {
        // Sem cabeçalho: código; classificação; tipo; descrição; entrada; saída; saldo.
        const numeric = columnsByIdentity(rows);
        if (numeric) return numeric;
        const wide = rows.filter((r) => r.length >= 6 && isCode(r[1]));
        if (wide.length === 0) {
            const onlyBalance = rows.slice(0, 80).some((r) => r.filter((c) => clean(c).length < 40).some((c) => /^SALDO/.test(fold(c))));
            fail(onlyBalance
                ? 'Este arquivo só tem saldo. Preciso das colunas de débito e crédito, que são o movimento do mês.'
                : 'Não achei as colunas de débito e crédito. Confira se o arquivo é o balancete, em CSV ou Excel.');
        }
        return { start: 0, first: 4, second: 5, kind: 'entrada-saida', code: 1, name: 3, type: 2, previous: -1, balance: 6, shifted: true };
    }
    const { cells, index, first, second, kind, mustFit = false } = header;
    const body = rows.slice(index + 1);
    const values = new Set([first, second, ...cells.map((c, i) => (/SALDO|\bDEB|\bCRED|\bENTRADA|\bSAIDA/.test(c) ? i : -1))]);
    const width = Math.max(...rows.slice(index, index + 200).map((r) => r.length));
    const score = [...Array(width).keys()].filter((i) => !values.has(i)).map((i) => ({
        i,
        title: cells[i] ?? '',
        dotted: body.filter((r) => /^\d+[.]\d/.test(clean(r[i])) && !DATE.test(clean(r[i]))).length,
        codes: body.filter((r) => isCode(r[i]) || CODE_AND_NAME.test(clean(r[i]))).length,
        texts: body.filter((r) => isText(r[i])).length,
    }));
    const best = (list, key) => [...list].sort((a, b) => b[key] - a[key])[0];
    const withCodes = score.filter((s) => s.codes > 0);
    const code = withCodes.find((s) => /^CLASSIF|^ESTRUT|^MASCARA/.test(s.title) && s.codes >= body.length * 0.2)
        ?? (withCodes.some((s) => s.dotted > 0) ? best(withCodes, 'dotted') : withCodes.find((s) => /^CONTA|^COD/.test(s.title)) ?? best(withCodes, 'codes'));
    if (!code) fail('Achei os valores, mas não o código das contas (como 3.1.01). Exporte o balancete com a classificação.');
    const name = best(score.filter((s) => s.i !== code.i && s.texts > 0), 'texts');
    const at = alignValues(body, cells, [...values].filter((i) => i >= 0).sort((a, b) => a - b), { code: code.i, name: name?.i ?? -1 });
    // Título numa coluna e valor em outra, sem dar para ligar pela ordem: só vale se a conta do saldo fechar.
    const filled = (i) => body.some((r) => isCode(r[code.i]) && clean(r[i]) !== '' && parseValue(r[i]) !== null);
    if (!filled(at(first)) || !filled(at(second))) {
        const deduced = columnsByIdentity(rows, index + 1);
        if (deduced) return { ...deduced, type: cells.findIndex((c) => /^(S|T|TIPO|TP|S\/A|A\/S)\.?$/.test(c)) };
    }
    return {
        start: index + 1, first: at(first), second: at(second), kind, code: code.i, name: name?.i ?? -1,
        type: cells.findIndex((c) => /^(S|T|TIPO|TP|S\/A|A\/S)\.?$/.test(c)),
        previous: at(cells.findIndex((c) => /SALDO.*(ANT|INICIAL)/.test(c))),
        balance: at(cells.findIndex((c, i) => /SALDO/.test(c) && !/ANT|INICIAL|\bDEB|\bCRED/.test(c) && i > Math.min(first, second))),
        shifted: false, mustFit, moved: at(first) !== first || at(second) !== second,
    };
}

// ------------------------------------------------------------------ saldo anterior + débito − crédito = saldo atual

const near = (a, b) => Math.abs(cents(a) - cents(b)) <= 2;
/** A conta fecha de um jeito (saldo com sinal) ou do outro (saldo sem sinal, em conta de natureza credora). */
const closes = ({ previous, first, second, balance }) => {
    const move = first - second;
    return [previous + move, previous - move, -previous + move].some((v) => near(Math.abs(v), Math.abs(balance)));
};
/** Só o movimento que muda o saldo prova alguma coisa: com débito igual ao crédito, qualquer ordem fecha. */
const proves = (a) => a.previous !== null && a.balance !== null && !near(a.first, a.second) && !(near(a.previous, 0) && near(a.balance, 0));

/**
 * Débito e crédito trocados também fecham a conta de cima. Quem desfaz a dúvida é
 * o Ativo, que cresce no débito: > 0 se as colunas estão certas, < 0 se trocadas,
 * 0 se o arquivo não tem Ativo para dizer.
 */
function direction(accounts) {
    const root = accounts.find((a) => roleOf(a.name)?.role === 'ativo');
    if (!root) return 0;
    const top = (code) => (/[./-]/.test(code) || /[./-]/.test(accounts.map((a) => a.code).join('')) ? code.split(/[./-]/)[0].replace(/^0+(?=\d)/, '') : code[0]);
    return accounts.filter((a) => proves(a) && top(a.code) === top(root.code)).reduce((sum, { previous, first, second, balance }) => {
        const straight = near(previous + first - second, balance);
        const reversed = near(previous - first + second, balance);
        return sum + (straight === reversed ? 0 : straight ? 1 : -1);
    }, 0);
}

/** Parte das contas com movimento em que o saldo fecha. Null = o arquivo não traz como conferir. */
function identity(accounts) {
    const known = accounts.filter(proves);
    return known.length < 3 ? null : known.filter(closes).length / known.length;
}

/**
 * Arquivo sem títulos (texto puro): as quatro últimas colunas de números, se a
 * conta do saldo fechar em quase todas as linhas. Se não fechar, não adivinha.
 */
function columnsByIdentity(rows, start = 0) {
    const body = rows.slice(start).filter((r) => r.some(isCode) && r.some(isText));
    if (body.length < 5) return null;
    const width = Math.max(...body.map((r) => r.length));
    const share = (test) => [...Array(width).keys()].map((i) => body.filter((r) => test(r[i])).length / body.length);
    const money = share((v) => typeof v === 'number' || (clean(v) !== '' && !isText(v) && parseValue(v) !== null && /[.,]\d{2}\s*[DC]?\)?-?$/i.test(clean(v))));
    const values = money.map((v, i) => (v >= 0.5 ? i : -1)).filter((i) => i >= 0);
    if (values.length !== 4) return null;
    const codes = share((v) => isCode(v));
    const dotted = share((v) => /^\d+[.]\d/.test(clean(v)));
    const top = (list, except = []) => list.map((v, i) => [v, i]).filter(([, i]) => !values.includes(i) && !except.includes(i)).sort((a, b) => b[0] - a[0])[0] ?? [0, -1];
    const code = top(dotted)[0] >= 0.3 ? top(dotted)[1] : top(codes)[1];
    const name = top(share(isText), [code])[1];
    if (code < 0 || name < 0) return null;
    const [previous, first, second, balance] = values;
    const col = { start, first, second, kind: 'debito-credito', code, name, type: -1, previous, balance, shifted: false, mustFit: true };
    const accounts = readAccounts(rows, col);
    const fit = identity(accounts);
    // Sem título nenhum, só o Ativo diz qual das duas colunas do meio é o débito.
    const side = direction(accounts);
    if (fit === null || fit < 0.95 || side === 0) return null;
    return side > 0 ? col : { ...col, first: second, second: first };
}

/**
 * Quando as colunas foram deduzidas (título de "saldo", valor ao lado do título,
 * arquivo sem títulos), a conta do saldo precisa fechar: trocadas, dariam um mês
 * errado sem ninguém perceber. Com títulos claros, vira só um aviso.
 */
function assertIdentity(accounts, col) {
    const fit = identity(accounts);
    if ((col.mustFit && (fit === null || fit < 0.95)) || (col.moved && fit !== null && fit < 0.5) || ((col.mustFit || col.moved) && direction(accounts) < 0)) {
        fail('Achei as colunas, mas saldo anterior, débito, crédito e saldo atual não fecham entre si. Exporte de novo o balancete com essas quatro colunas, sem outras no meio.');
    }
    return fit;
}

function readAccounts(rows, col) {
    const accounts = [];
    for (let i = col.start; i < rows.length; i++) {
        let r = rows[i];
        // Sem cabeçalho, a coluna "tipo" pode faltar: tudo anda uma casa para a esquerda.
        if (col.shifted && clean(r[2]).length > 1) r = [r[0], r[1], '', ...r.slice(2)];
        const cell = clean(r[col.code]).replace(/^(\d+(?:,\d+)+)/, (m) => m.replace(/,/g, '.'));
        if (DATE.test(cell)) continue;
        const both = cell.match(CODE_AND_NAME);
        if (!both && !CODE.test(cell)) continue;
        const name = col.name >= 0 && isText(r[col.name]) ? clean(r[col.name])
            : both ? clean(both[2]) : clean(r.find((c, k) => k > col.code && k !== col.type && isText(c)));
        if (!name) continue;
        const first = parseValue(r[col.first]);
        const second = parseValue(r[col.second]);
        accounts.push({
            row: i + 1, code: (both ? both[1] : cell).replace(/\.$/, '').replace(/-\d$/, ''), name,
            total: col.type >= 0 && /^[ST]$/.test(fold(r[col.type])),
            first: first ?? 0, second: second ?? 0,
            previous: col.previous >= 0 ? parseValue(r[col.previous]) : null,
            balance: col.balance >= 0 ? parseValue(r[col.balance]) : null,
        });
    }
    // Coluna quase toda negativa é só o jeito de escrever (saída com "−"). Um negativo isolado é estorno mesmo.
    for (const side of ['first', 'second']) {
        const negative = accounts.filter((a) => a[side] < 0).length;
        if (negative > accounts.filter((a) => a[side] > 0).length) for (const a of accounts) a[side] = -a[side] || 0;
    }
    if (accounts.length === 0) fail('Nenhuma conta lida. Confira se o arquivo é o balancete, com código, nome, débito e crédito.');
    if (accounts.every((a) => a.first === 0 && a.second === 0)) fail('Achei as contas, mas todas estão sem débito e crédito. Confira se o mês teve movimento e se os valores estão embaixo dos títulos Débito e Crédito.');
    return accounts;
}

// ------------------------------------------------------------------ árvore de contas

/**
 * Liga cada conta aos grupos acima dela e devolve só as que valem: as que não
 * têm nenhuma abaixo. Somar um grupo e as contas dele contaria duas vezes.
 */
function leavesOf(accounts) {
    const dotted = accounts.some((a) => /[./]/.test(a.code));
    const tree = treeOf(accounts, dotted);
    if (dotted) return tree;
    // Código sem ponto pode ser só o número reduzido da conta: "5" não é grupo de "523". Aí os totais não batem.
    const fit = tree.groups.filter((g) => g.fits).length;
    return tree.groups.length > 0 && fit / tree.groups.length < 0.6 ? treeOf(accounts, dotted, true) : tree;
}

function treeOf(accounts, dotted, flat = false) {
    const sameWidth = !dotted && new Set(accounts.map((a) => a.code.length)).size === 1;
    const partsOf = (a) => {
        if (flat) return [a.code];
        if (!dotted) return [...(sameWidth && a.total ? a.code.replace(/0+$/, '') || a.code : a.code)];
        const parts = a.code.split(/[./-]/).map((p) => p.replace(/^0+(?=\d)/, ''));
        while (parts.length > 1 && /^0*$/.test(parts[parts.length - 1])) parts.pop(); // "3.1.00.000" é o grupo 3.1
        return parts;
    };
    const byKey = new Map();
    for (const a of accounts) {
        a.parts = partsOf(a);
        a.key = a.parts.join('.');
        const seen = byKey.get(a.key);
        if (!seen || (seen.first + seen.second === 0 && a.first + a.second > 0)) byKey.set(a.key, a);
    }
    const children = new Map();
    for (const a of accounts) {
        a.path = [];
        for (let n = 1; n < a.parts.length; n++) {
            const up = byKey.get(a.parts.slice(0, n).join('.'));
            if (up) a.path.push(up);
        }
        a.top = a.parts[0];
        const parent = a.path[a.path.length - 1];
        if (parent) children.set(parent.key, [...(children.get(parent.key) ?? []), a]);
    }
    const leaves = accounts.filter((a) => !children.has(a.key)).map((a) => ({ ...a, id: String(a.row), note: a.total ? 'O arquivo só traz o total deste grupo.' : null }));
    // O grupo vale mais que as contas dele: falta conta no arquivo, e o valor não pode sumir.
    const groups = [];
    for (const [key, list] of children) {
        const group = byKey.get(key);
        const missing = (side) => { const d = cents(group[side]) - list.reduce((s, c) => s + cents(c[side]), 0); return d > 10 ? d / 100 : 0; };
        const [first, second] = [missing('first'), missing('second')];
        const total = (side) => list.reduce((s, c) => s + cents(c[side]), 0);
        const over = ['first', 'second'].some((side) => cents(group[side]) !== 0 && total(side) - cents(group[side]) > 10);
        // Alguns arquivos trazem no grupo só a diferença entre débito e crédito.
        const net = Math.abs((total('first') - total('second')) - (cents(group.first) - cents(group.second))) <= 10;
        groups.push({ name: group.name, over: over && !net, fits: net });
        if (first || second) {
            leaves.push({
                ...group, id: `g${group.row}`, name: `${group.name} (diferença do grupo)`, path: [...group.path, group], first, second, previous: null, balance: null,
                note: 'O total do grupo é maior que a soma das contas dele no arquivo.',
            });
        }
    }
    return { leaves, groups };
}

// ------------------------------------------------------------------ natureza

const RETURNS = /DEVOLUC|CANCELAD|CANCELAMENT|ABATIMENT|DESCONTOS? INCONDICIONA/;
/** Nomes que já dizem que o valor diminui: não precisam de aviso. */
const EXPECTED_NEGATIVE = /DEVOLUC|ESTORNO|CANCELA|ABATIMENT|RECUPERAC|ESTOQUES? FINA|(SOBRE|S\/) COMPRAS?/;
const DEDUCTIONS = /DEDUC|(DEVOLUC|CANCELAMENT|ABATIMENT).*(VENDA|RECEITA|SERVICO)|VENDAS? CANCELAD|(IMPOSTO|TRIBUTO|CONTRIBUIC).*(SOBRE|S\/|INCIDENTE).*(VENDA|FATURAMENTO|RECEITA|SERVICO)/;
const STRONG = [['receita', /\bRECEITAS?\b|\bFATURAMENTO\b/], ['custo', /\bCUSTOS?\b|\bC[PM]V\b|\bCSP\b|GASTOS GERAIS DE (FABRIC|PRODUC)/], ['despesa', /\bDESPESAS?\b/]];
const WEAK = [['receita', /^(RE)?VENDAS?\b/], ['custo', /^COMPRAS?\b|MATERIAS?.PRIMAS?|MAO DE OBRA DIRETA|\bINSUMOS?\b|(SOBRE|S\/|DE) COMPRAS?\b/], ['despesa', /^GASTOS?\b/]];
const PATRIMONIAL = new Set(['ativo', 'passivo', 'compensacao']);

/** O que um nome diz: { role, strong }. "Misto" é grupo com mais de uma natureza ("Custos e despesas"). */
function roleOf(name) {
    let n = fold(name).replace(/^[\s()\-–+=.\d]+/, '');
    if (/^(\w )+\w$/.test(n)) n = n.replace(/ /g, ''); // "A T I V O"
    if (/^ATIVO\b/.test(n)) return { role: 'ativo', strong: true };
    if (/^PASSIVO\b|^PATRIMONIO LIQUIDO/.test(n)) return { role: 'passivo', strong: true };
    if (/^(CONTAS? DE )?COMPENSAC/.test(n)) return { role: 'compensacao', strong: true };
    if (/APURACAO|ENCERRAMENTO/.test(n)) return { role: 'encerramento', strong: true };
    if (DEDUCTIONS.test(n) && !/COMPRA/.test(n)) return { role: 'deducao', strong: true };
    const hits = STRONG.map(([role, re]) => ({ role, at: n.search(re) })).filter((h) => h.at >= 0).sort((a, b) => a.at - b.at);
    if (hits.length > 1 && /\b(E|OU)\b|[/,&+]/.test(n.slice(hits[0].at, hits[1].at))) return { role: 'misto', strong: true };
    if (hits.length > 0) return { role: hits[0].role, strong: true };
    if (/RESULTADO/.test(n)) return { role: /DEVEDOR/.test(n) ? 'despesa' : /CREDOR/.test(n) ? 'receita' : 'misto', strong: true };
    const weak = WEAK.find(([, re]) => re.test(n));
    return weak ? { role: weak[0], strong: false } : null;
}

/** Natureza dada pelos grupos: saldo (ativo e passivo) em qualquer nível; senão, o grupo claro mais próximo. */
function structuralRole(leaf) {
    const roles = leaf.path.map((g) => roleOf(g.name)).filter(Boolean);
    const saldo = roles.find((r) => PATRIMONIAL.has(r.role));
    if (saldo) return saldo.role;
    // "Receitas e despesas financeiras" dentro de Despesas: o nome da conta e o lado decidem.
    const last = leaf.path.findLast((g) => roleOf(g.name));
    if (last && roleOf(last.name).role === 'misto' && /RECEITA/.test(fold(last.name))) return null;
    const near = [...roles].reverse().filter((r) => r.role !== 'misto');
    return (near.find((r) => r.strong) ?? near[0])?.role ?? null;
}

const BALANCE_NAMES = /\bA (RECEBER|PAGAR|RECOLHER|RECUPERAR|COMPENSAR|APROPRIAR)\b|^CAIXA\b|^BANCOS?\b|^CLIENTES?\b|^FORNECEDOR|^ESTOQUE|CAPITAL SOCIAL|ACUMULAD|IMOBILIZAD|^ADIANTAMENTO|^DUPLICATAS|^EMPRESTIMOS?\b|^FINANCIAMENTOS?\b|^APLICAC/;
const EXPENSE_NAMES = /ALUGUE|ENERGIA|\bAGUA\b|TELEFON|INTERNET|HONORARIO|MATERIAL (DE )?(ESCRIT|EXPED|LIMPEZA|CONSUMO)|MANUTENC|SEGURO|LIMPEZA|VIGILANCIA|SOFTWARE|SISTEMA|CORREIO|CARTORIO|DEPRECIAC|COMBUSTIV|CONDOMINIO|ASSINATURA|SERVICOS? (DE|PRESTADOS? POR) TERCEIRO/;
const FINANCIAL_INCOME = /RENDIMENT|JUROS (ATIVOS?|RECEBID)|DESCONTOS? OBTID|RECEITAS? FINANC/;

/** Só com o nome da conta e o lado do movimento: para arquivos sem os grupos. */
function roleByName(leaf) {
    const n = fold(leaf.name);
    const debit = leaf.debit > leaf.credit;
    if (BALANCE_NAMES.test(n) && !leaf.path.some((g) => roleOf(g.name))) return 'ativo';
    if (taxLine(n) && debit) return 'deducao';
    const own = roleOf(leaf.name);
    if (own && own.role !== 'misto') return own.role;
    if (!debit) return FINANCIAL_INCOME.test(n) || /ALUGUE|SERVICOS? PRESTADOS?$|PRESTACAO DE SERVICO/.test(n) ? 'receita' : null;
    return EXPENSE_NAMES.test(n) || classifyExpense(n).id !== 'desp_administrativas' ? 'despesa' : null;
}

// ------------------------------------------------------------------ linha do resultado

/** Imposto sobre a venda pelo nome da conta. "DAS" só como guia do Simples: "Custo DAS vendas" não é imposto. */
function taxLine(n) {
    if (/DIFAL|DIFERENCIAL DE ALIQUOTA/.test(n)) return 'ded_difal';
    if (/\bICMS\b|SIMPLES (NACIONAL|FED)|^(GUIA )?DAS\b(?! \w+S\b)/.test(n)) return 'ded_icms';
    if (/\bPIS\b/.test(n)) return 'ded_pis';
    if (/\bCOFINS\b/.test(n)) return 'ded_cofins';
    if (/\bISS(QN)?\b/.test(n)) return 'ded_iss';
    if (/\bFUST\b|\bFUNT+EL+\b/.test(n)) return 'ded_telecom';
    return null;
}

function profitTaxLine(n) {
    if (/\bCSLL\b|CONTRIBUICAO SOCIAL( (S\/|SOBRE|S )|$)/.test(n)) return 'csll';
    if (/\bIRPJ\b|IMPOSTO DE RENDA|PROVISAO PARA (O )?IR\b/.test(n) && !/RETID|FONTE|IRRF/.test(n)) return 'irpj';
    return null;
}

const names = (leaf) => [leaf.name, ...[...leaf.path].reverse().map((g) => g.name)].map(fold);

/** Tipo de venda: o nome mais próximo que diga um só ("Vendas e serviços" não decide). */
function saleLine(leaf) {
    for (const n of names(leaf)) {
        const hits = [['rec_servicos', /SERVIC/], ['rec_mercadorias', /MERCADORIA|REVENDA/], ['rec_alugueis', /ALUGUE|LOCAC/], ['rec_produtos', /PRODUT|FABRICAC/]].filter(([, re]) => re.test(n));
        if (hits.length === 1) return hits[0][0];
    }
    return null;
}

function revenueLine(leaf) {
    const all = names(leaf);
    if (all.some((n) => /FINANCEIR|RENDIMENT|DESCONTOS? OBTID|VARIAC\w+ (CAMBIA|MONETARIA)/.test(n)) || /JUROS|APLICAC/.test(all[0])) return 'rec_financeiras';
    if (all.some((n) => /OUTRAS RECEITAS|NAO OPERACION|EVENTUAIS/.test(n)) || /GANHO|ALIENAC|RECUPERAC|REVERSAO|INDENIZAC|IMOBILIZAD|SUCATA|SUBVENC|DOACAO/.test(all[0])) return 'outras_receitas';
    return saleLine(leaf) ?? 'rec_produtos';
}

function expenseLine(leaf) {
    for (const g of [...leaf.path].reverse().map((x) => fold(x.name))) {
        if (/ADMINISTRATIV/.test(g)) continue;
        if (/PESSOAL|TRABALHIST|\bFOLHA\b|ENCARGOS SOCIAIS/.test(g)) return 'desp_pessoal';
        if (/COMERCIA|(COM|DE|SOBRE) VENDAS/.test(g)) return 'desp_comerciais';
        if (/TRIBUTARI|IMPOSTOS|FISCAIS/.test(g)) return 'desp_tributarias';
        if (/FINANCEIR|BANCARI/.test(g)) return 'desp_financeiras';
    }
    return classifyExpense(leaf.name).id;
}

const ABATE = 'abate'; // devolução: diminui a venda. A linha certa só se sabe depois de ler todas.

/** @returns {{ line: string|null, why: string }} `line` nulo = quem importa precisa escolher. */
function lineFor(leaf, role) {
    const n = fold(leaf.name);
    if (PATRIMONIAL.has(role)) {
        const loan = role === 'passivo' && [n, ...names(leaf)].some((x) => /EMPRESTIMO|FINANCIAMENTO/.test(x))
            && !names(leaf).some((x) => /LONGO PRAZO|NAO CIRCULANTE|A (TRANSCORRER|APROPRIAR)/.test(x));
        if (loan && leaf.debit > 0) return { line: 'capital', why: 'Pagamento de empréstimo: sai do caixa, não do resultado' };
        return { line: OUT, why: 'Conta de saldo (banco, clientes, estoque, dívidas)' };
    }
    if (role === 'encerramento' || (!role && /APURACAO|ENCERRAMENTO/.test(n)) || /^(LUCRO|PREJUIZO|RESULTADO)S? (LIQUIDO )?(DO|NO) (EXERCICIO|PERIODO)/.test(n)) return { line: OUT, why: 'Conta de encerramento do ano' };
    const profit = profitTaxLine(n);
    if (profit) return { line: profit, why: 'Imposto sobre o lucro, pelo nome da conta' };
    if (/SIMPLES NACIONAL/.test(n)) return { line: 'ded_icms', why: 'Imposto do Simples, pelo nome da conta' };

    if (role === 'receita' || role === 'deducao') {
        const tax = leaf.debit > leaf.credit || role === 'deducao' ? taxLine(n) : null;
        if (tax) return { line: tax, why: 'Imposto sobre a venda, pelo nome da conta' };
        if (RETURNS.test(n) || /\bIPI\b/.test(n)) return { line: ABATE, why: 'Devolução, desconto ou IPI: diminui a venda' };
        if (role === 'receita') return { line: revenueLine(leaf), why: leaf.path.length > 0 ? 'Está num grupo de receitas' : 'Venda ou receita, pelo nome da conta' };
        if (/COMISS/.test(n)) return { line: 'desp_comerciais', why: 'Comissão é despesa de venda' };
        const above = names(leaf).slice(1).map(taxLine).find(Boolean);
        if (above) return { line: above, why: 'Está no grupo desse imposto' };
        return { line: null, why: 'Está nas deduções da venda, mas o nome não diz qual imposto ou desconto é' };
    }
    if (role === 'custo') return { line: 'custo_vendas', why: leaf.path.length > 0 ? 'Está num grupo de custos' : 'Custo, pelo nome da conta' };
    if (role === 'despesa') return { line: expenseLine(leaf), why: leaf.path.length > 0 ? 'Está num grupo de despesas' : 'Despesa, pelo nome da conta' };
    if (names(leaf).some((x) => /FINANCEIR/.test(x))) {
        return { line: leaf.credit > leaf.debit ? 'rec_financeiras' : 'desp_financeiras', why: 'Grupo financeiro: o lado do movimento diz se é receita ou despesa' };
    }
    return { line: null, why: 'Nem o grupo nem o nome dizem se é receita, custo ou despesa' };
}

// ------------------------------------------------------------------ plano gerencial (1 = receita)

/**
 * O plano que o sistema já lia, sem ativo e passivo: 1 receita, 2 impostos e
 * custos variáveis, 3 custo, 4 e 5 despesa, 6 outras receitas, 14 fora do
 * resultado. Só vale quando o grupo 1 é mesmo receita e o nome do grupo não desmente.
 */
const MANAGERIAL = {
    1: ['receita'], 2: ['deducao', 'custo'], 3: ['custo'], 4: ['despesa'], 5: ['despesa'], 6: ['receita'], 14: [],
};

function managerialLine(leaf, groupRole) {
    const n = fold(leaf.name);
    const why = `Grupo ${leaf.top} do plano gerencial`;
    if (leaf.top === '14') return { line: 'capital', why: `${why}: fora do resultado` };
    if (leaf.top === '1') return lineFor(leaf, 'receita');
    if (leaf.top === '6') return { line: classifyOtherRevenue(leaf.name).id, why };
    const looksExpense = classifyExpense(leaf.name).id !== 'desp_administrativas';
    if (leaf.top === '2') {
        const tax = profitTaxLine(n) ?? taxLine(n);
        if (tax) return { line: tax, why: 'Imposto, pelo nome da conta' };
        if (RETURNS.test(n)) return { line: ABATE, why: 'Devolução ou desconto: diminui a venda' };
        if (/COMISS|DESCONTO/.test(n)) return { line: classifyExpense(leaf.name).id, why };
        if (groupRole === 'deducao' || (!groupRole && looksExpense)) return lineFor(leaf, groupRole);
        return { line: 'custo_vendas', why };
    }
    if (leaf.top === '3') return !groupRole && looksExpense ? { line: null, why: 'O grupo 3 costuma ser custo, mas o nome parece despesa' } : { line: 'custo_vendas', why };
    return { line: classifyExpense(leaf.name).id, why };
}

// ------------------------------------------------------------------ mês do arquivo

const MONTHS = [/\bJAN(EIRO)?\b/, /\bFEV(EREIRO)?\b/, /\bMAR(CO)?\b/, /\bABR(IL)?\b/, /\bMAIO?\b/, /\bJUN(HO)?\b/, /\bJUL(HO)?\b/, /\bAGO(STO)?\b/, /\bSET(EMBRO)?\b/, /\bOUT(UBRO)?\b/, /\bNOV(EMBRO)?\b/, /\bDEZ(EMBRO)?\b/];
const monthOf = (y, m) => (Number(m) >= 1 && Number(m) <= 12 ? `${y}-${String(m).padStart(2, '0')}` : null);

/** Todos os meses citados num trecho: "01/2026 a 03/2026", "janeiro a março de 2026", "31/03/2026", "2026-03". */
function monthsIn(s) {
    const found = new Set();
    const rest = s.replace(/\b(?:\d{1,2}\/)?(\d{1,2})\/(20\d{2})\b/g, (_, m, y) => { found.add(monthOf(y, m)); return ' '; })
        .replace(/\b(20\d{2})-(\d{2})\b/g, (_, y, m) => { found.add(monthOf(y, m)); return ' '; });
    const years = [...new Set(rest.match(/\b20\d{2}\b/g) ?? [])];
    for (const y of years) MONTHS.forEach((re, i) => { if (re.test(rest)) found.add(monthOf(y, i + 1)); });
    found.delete(null);
    return [...found].sort();
}

/** @returns {{ month: string|null, sure: boolean }} `sure` falso = veio do nome do arquivo ou da data de emissão. */
function findMonth(rows, filename) {
    const several = (what) => fail(`Este arquivo soma ${what}. Exporte um balancete para cada mês.`);
    const top = (findHeader(rows)?.index ?? 20) + 3;
    const text = rows.slice(0, top).concat(rows.slice(Math.max(top, rows.length - 10))).map((r) => Array.from(r, fold).join(' ')).join('\n');
    const range = text.match(/(\d{2}\/\d{2}\/\d{4})\s*(?:A|ATE|-|–)\s*(\d{2}\/\d{2}\/\d{4})/);
    const labels = [...text.matchAll(/\b(?:PERIODO|COMPETENCIA|REFERENCIA|MES\/ANO|MES)\b[:\s]*([^\n]{4,80})/g)]
        .map((m) => m[1].split(/EMISSAO|EMITID|IMPRESS|\bDATA\b|PAGINA|\bPAG\b|FOLHA|\bHORA/)[0]);
    for (const stated of [...(range ? [range[0]] : []), ...labels]) {
        const months = monthsIn(stated);
        if (months.length > 1) several(`de ${months[0].split('-').reverse().join('/')} a ${months.at(-1).split('-').reverse().join('/')}`);
        if (months.length === 1) return { month: months[0], sure: true };
        if (/TRIMESTRE|SEMESTRE|\bANUAL\b|^\s*(ANO\b\D{0,6})?20\d{2}\s*$/.test(stated)) several('mais de um mês');
    }
    const file = fold(filename).replace(/_/g, ' ');
    const iso = file.match(/(20\d{2})[-. ]?(0[1-9]|1[0-2])(?!\d)/);
    const br = file.match(/(?<!\d)(0[1-9]|1[0-2])[-. ]?(20\d{2})/);
    const named = monthsIn(file);
    const fromFile = iso ? monthOf(iso[1], iso[2]) : br ? monthOf(br[2], br[1]) : named.length === 1 ? named[0] : null;
    if (fromFile) return { month: fromFile, sure: false };
    const issued = text.match(/(?:EMISSAO|EMITIDO EM)[:\s]+(\d{2}\/\d{2}\/\d{4})/);
    return { month: issued ? monthsIn(issued[1])[0] ?? null : null, sure: false };
}

// ------------------------------------------------------------------ leitura completa

/** Natureza das contas sem grupo claro, vista pelas vizinhas: 3 ou mais nomes conhecidos e 80% deles iguais. */
function groupMajority(leaves) {
    const tally = new Map();
    for (const l of leaves) {
        if (l.structural) continue;
        const role = roleByName(l);
        if (!role) continue;
        const t = tally.get(l.top) ?? {};
        t[role] = (t[role] ?? 0) + 1;
        tally.set(l.top, t);
    }
    return new Map([...tally].map(([top, t]) => {
        const total = Object.values(t).reduce((a, b) => a + b, 0);
        const [role, count] = Object.entries(t).sort((a, b) => b[1] - a[1])[0];
        return [top, total >= 3 && count / total >= 0.8 ? role : null];
    }));
}

/** Lado esperado de cada natureza, para conferir ou descobrir qual coluna é o débito. */
const expectsCredit = (role) => (role === 'receita' ? true : ['deducao', 'custo', 'despesa'].includes(role) ? false : null);

function setSides(leaves, kind, managerial) {
    let firstIsDebit = kind === 'debito-credito';
    if (kind === 'entrada-saida') {
        let votes = 0;
        for (const l of leaves) {
            const credit = expectsCredit(l.structural ?? roleOf(l.name)?.role);
            if (credit === null || l.first === l.second) continue;
            votes += (l.second > l.first) === credit ? 1 : -1;
        }
        firstIsDebit = votes === 0 ? !managerial : votes > 0;
    }
    for (const l of leaves) {
        l.debit = firstIsDebit ? l.first : l.second;
        l.credit = firstIsDebit ? l.second : l.first;
    }
}

/**
 * Depois do encerramento, o débito da receita e o crédito da despesa trazem o
 * período inteiro. Se ele é feito todo mês, débito e crédito ficam iguais.
 */
function assertNotClosed(leaves) {
    const known = leaves.filter((l) => expectsCredit(l.structural) !== null && l.debit + l.credit > 0 && !RETURNS.test(fold(l.name)));
    if (known.length < 3) return;
    const closed = known.filter((l) => {
        if (l.balance !== null && l.previous !== null && Math.abs(l.previous) > 0.005) return Math.abs(l.balance) < 0.005;
        return Math.abs(l.credit - l.debit) < 0.005 || (l.credit > l.debit) !== expectsCredit(l.structural);
    });
    if (closed.length / known.length >= 0.6) fail('Este balancete parece ter sido tirado depois do encerramento: as contas de resultado foram zeradas. Exporte de novo sem o encerramento (em alguns sistemas, é a opção “Desconsiderar zeramento”).');
}

const isRevenue = (line) => LINES.some((l) => l.type === 'REVENUE' && l.id === line && l.column);

/** Valor da conta na linha escolhida, com o sinal certo. */
function valueIn(account, line) {
    if (line === OUT || !line) return 0;
    // DRE que escreve tudo positivo e conta sem grupo: o lado só se sabe pelo lugar escolhido.
    if (account.livre) return Math.abs(account.debito - account.credito);
    if (line === 'capital') return account.saldo ? account.debito : Math.abs(account.debito - account.credito);
    const v = (cents(account.credito) - cents(account.debito)) / 100;
    return isRevenue(line) ? v : v === 0 ? 0 : -v;
}

/**
 * Onde cada conta entra. Cada `leaf` traz nome, código, grupos acima, débito e crédito.
 * `known(leaf)` devolve a linha quando já se sabe de outro jeito.
 */
function placeAccounts(leaves, known = () => null) {
    const majority = groupMajority(leaves);
    const contas = leaves.filter((l) => Math.abs(l.debit) + Math.abs(l.credit) > 0.004).map((l) => {
        const saldoGroup = PATRIMONIAL.has(majority.get(l.top));
        let role = l.structural;
        let suggestion = known(l);
        if (!suggestion) {
            const sure = role || (saldoGroup && l.path.length === 0);
            if (!role) role = sure ? 'ativo' : roleByName(l);
            suggestion = lineFor(l, role);
            // Só o nome da conta diz que é saldo ("Banco X tarifas" pode ser gasto): a pessoa confere.
            if (!sure && suggestion.line === OUT) { l.guessed = true; l.note ??= 'Pelo nome, parece conta de saldo, e ficou de fora. Se for gasto ou venda do mês, escolha o lugar dela.'; }
            const near = majority.get(l.top);
            if (!suggestion.line && !role && near && expectsCredit(near) === (l.credit > l.debit)) {
                suggestion = { ...lineFor(l, near), why: `As outras contas do grupo ${l.top} são desse tipo` };
                l.note ??= 'Decidi pelas contas vizinhas.';
            }
        }
        return {
            id: l.id, codigo: l.code, nome: l.name, grupo: l.path.map((g) => g.name), debito: l.debit, credito: l.credit, ...(l.free ? { livre: true } : {}),
            saldo: PATRIMONIAL.has(role), linha: suggestion.line, motivo: suggestion.why, nota: l.note, conferir: Boolean(l.guessed),
        };
    });

    // Devolução sem tipo no nome diminui a maior linha de venda do arquivo, para nenhuma ficar negativa.
    const sales = new Map();
    for (const c of contas) if (/^rec_(produtos|mercadorias|servicos|alugueis)$/.test(c.linha ?? '')) sales.set(c.linha, (sales.get(c.linha) ?? 0) + valueIn(c, c.linha));
    const main = [...sales].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null;
    for (const c of contas) {
        if (c.linha === ABATE) {
            const own = saleLine({ name: c.nome, path: [] });
            c.linha = own && sales.get(own) > 0 ? own : main;
            if (!c.linha) c.motivo = 'É devolução ou desconto, mas não achei nenhuma venda no arquivo';
        } else if (c.linha && c.linha !== OUT && valueIn(c, c.linha) < 0 && !EXPECTED_NEGATIVE.test(fold(c.nome))) c.nota ??= 'Está do lado contrário: entra diminuindo.';
        c.conferir ||= Boolean(c.nota) && c.linha !== OUT;
    }
    return contas;
}

/**
 * Lê o arquivo inteiro. Não grava nada.
 * @returns {{ mes, mes_certo, cnpj, contas: Array<{ id, codigo, nome, grupo, debito, credito, saldo, linha, motivo, nota, conferir }>, confere, avisos }}
 */
function read(buffer, filename) {
    let rows;
    try { rows = rowsOf(buffer); } catch (e) { fail(e.status ? e.message : 'Não consegui abrir este arquivo. Ele é um CSV ou Excel?'); }
    const { month, sure } = findMonth(rows, filename);
    const col = findColumns(rows);
    const headerEnd = Math.min(20, col.start > 0 ? col.start - 1 : Math.max(0, rows.findIndex((r) => r.some(isCode) && r.some(isText))));
    const accounts = readAccounts(rows, col);
    const fit = assertIdentity(accounts, col);
    const { leaves, groups } = leavesOf(accounts);
    for (const l of leaves) l.structural = structuralRole(l);

    const hasBalanceSheet = leaves.some((l) => PATRIMONIAL.has(l.structural));
    const first = leaves.filter((l) => l.top === '1');
    const firstRoles = first.map((l) => l.structural ?? roleOf(l.name)?.role).filter(Boolean);
    const managerial = !hasBalanceSheet && firstRoles.length > 0 && firstRoles.filter((r) => r === 'receita' || r === 'deducao').length / first.length > 0.5;
    const topRole = (l) => { const r = l.path[0] ?? (l.parts.length === 1 ? l : null); const role = r ? roleOf(r.name)?.role : null; return role === 'misto' ? null : role; };
    const fits = (l) => managerial && MANAGERIAL[l.top] && (!topRole(l) || MANAGERIAL[l.top].includes(topRole(l)));

    // No plano gerencial, o número do grupo também ajuda a descobrir o lado do débito.
    if (managerial) for (const l of leaves) if (!l.structural && fits(l)) l.structural = MANAGERIAL[l.top][0] ?? null;
    setSides(leaves, col.kind, managerial);
    assertNotClosed(leaves);

    const contas = placeAccounts(leaves, (l) => (fits(l) ? managerialLine(l, topRole(l)) : null));

    const relevant = contas.filter((c) => c.linha !== OUT && (c.linha === null || Math.abs(valueIn(c, c.linha)) >= 0.005));
    if (!relevant.some((c) => c.linha !== 'capital')) fail('Não achei contas de receita, custo ou despesa com movimento. Confira se o balancete não é só de ativo e passivo.');
    const sum = (k) => contas.reduce((a, c) => a + cents(c[k]), 0) / 100;
    const complete = contas.some((c) => c.saldo);
    const balanced = Math.abs(sum('debito') - sum('credito')) < 0.05;
    const over = groups.find((g) => g.over);
    const avisos = [
        ...(complete && !balanced ? ['Os débitos e os créditos do arquivo não fecham: pode faltar conta nele.'] : []),
        ...(fit !== null && fit < 0.95 ? ['Em algumas contas, o saldo anterior mais o movimento não dá o saldo atual. Confira os valores.'] : []),
        ...(over ? [`As contas de "${over.name}" somam mais que o total do grupo: pode haver conta repetida no arquivo.`] : []),
    ];
    return {
        mes: month, mes_certo: sure,
        // Só o que vem antes das contas: a coluna "Participante" traz o CNPJ de clientes e fornecedores.
        cnpj: rows.slice(0, headerEnd).flat().map(findCnpj).find(Boolean) ?? null,
        topo: rows.slice(0, headerEnd).map((r) => r.map(clean).filter(Boolean).join(' ')).join(' ').slice(0, 600),
        contas: [...relevant, ...contas.filter((c) => c.linha === OUT)],
        confere: complete ? balanced : null,
        avisos,
    };
}

// ------------------------------------------------------------------ escolhas → lançamento

const lineChoice = (id) => (id === OUT ? { id: OUT } : [lineOf('REVENUE', id), lineOf('EXPENSE', id)].find((l) => l?.column) ?? null);

/** Coluna do mês. O adicional do IRPJ e o FUNTTEL têm coluna própria. */
function columnOf(line, name) {
    if (line.id === 'irpj' && /ADICIONAL/.test(fold(name))) return 'tax_additional_irpj';
    if (line.id === 'ded_telecom' && /FUNT+EL/.test(fold(name))) return 'tax_funtell';
    return line.column;
}

/**
 * Junta a leitura com o que a pessoa trocou ({ id da conta: linha }).
 * @returns {{ columns: Object, details: Array<{ line, type, amount, description }> }}
 */
function resolve(reading, choices = {}) {
    const known = new Set(reading.contas.map((c) => c.id));
    if (Object.keys(choices).some((id) => !known.has(id))) fail('As escolhas não são deste arquivo. Leia o arquivo de novo.');
    const totals = {};
    const details = new Map();
    let pending = 0;
    for (const c of reading.contas) {
        const line = lineChoice(choices[c.id] ?? c.linha);
        if (!line) { if (choices[c.id]) fail('Escolha uma linha válida do resultado.'); pending += 1; continue; }
        if (line.id === OUT) continue;
        const value = cents(valueIn(c, line.id));
        if (value === 0) continue;
        const column = columnOf(line, c.nome);
        totals[column] = (totals[column] ?? 0) + value;
        if (line.id === 'capital') continue;
        const key = `${column}|${line.id}|${fold(c.nome)}`;
        const d = details.get(key) ?? { line: line.id, type: line.type, amount: 0, description: c.nome };
        d.amount += value;
        details.set(key, d);
    }
    if (pending > 0) fail(pending === 1 ? 'Falta dizer onde entra 1 conta.' : `Falta dizer onde entram ${pending} contas.`);
    return {
        columns: Object.fromEntries(Object.entries(totals).map(([k, v]) => [k, v / 100])),
        details: [...details.values()].filter((d) => d.amount !== 0).map((d) => ({ ...d, amount: d.amount / 100 })),
    };
}

module.exports = {
    read, resolve, valueIn, parseValue, roleOf, OUT,
    // A DRE pronta (dreFile.js) usa as mesmas regras.
    rowsOf, fail, clean, fold, cents, isCode, isText, CODE_AND_NAME, monthsIn, findHeader, structuralRole, roleByName, placeAccounts, isRevenue, FINANCIAL_INCOME, RETURNS,
};
