'use strict';

/**
 * Leitor de DRE pronta (CSV ou Excel), do jeito que cada sistema exporta: os
 * meses lado a lado, um período só, ou em escada (contas numa coluna, totais na
 * seguinte). Devolve uma leitura por mês, no mesmo formato do balancete, para
 * passar pela mesma conferência.
 *
 * O perigo da DRE é somar um total e as contas dele. Quem é total sai do código,
 * do recuo ou da própria soma; no fim, o lucro calculado é comparado com o que o
 * arquivo diz, e a diferença aparece para quem importa.
 */

const { findCnpj } = require('../../lib/cnpj');
const { structure } = require('../dre/engine');
const { LINES } = require('../finance/lines');
const {
    rowsOf, fail, clean, fold, cents, isCode, isText, parseValue, CODE_AND_NAME, monthsIn, structuralRole, roleByName, roleOf, placeAccounts, FINANCIAL_INCOME, RETURNS,
} = require('./balancete');

const MONTH_WORDS = ['JAN', 'FEV', 'MAR', 'ABR', 'MAI', 'JUN', 'JUL', 'AGO', 'SET', 'OUT', 'NOV', 'DEZ'];
const pad = (n) => String(n).padStart(2, '0');
const sum = (list) => list.reduce((a, b) => a + b, 0);

/** Totais que a DRE vai mostrando no caminho. Nunca são conta. */
const RESULT = /^(LUCRO|PREJUIZO|RESULTADO|SUPERAVIT|DEFICIT|EBITDA?|LAJIDA|LAIR|MARGEM|TOTA(L|IS)|SUB ?TOTAL|SOMA)\b|^(RECEITAS?|VENDAS?|FATURAMENTO)( OPERACIONA(L|IS))?( DE VENDAS)? LIQUID/;
const MAYBE_GROUP = /^(RESULTADO|RECEITAS?|DESPESAS?|ENCARGOS|OUTR[AO]S).*(FINANCEIR|NAO OPERACION|OUTR)|^OUTR[AO]S RESULTADOS/;
const bare = (name) => fold(name).replace(/^[\s(]*[-–−+=±/)\s(]*\)?\s*/, '').replace(/^\d+[.\d]*\s*[-–.)]?\s*/, '');
const isResult = (name) => /^[\s(]*=/.test(clean(name)) || (RESULT.test(bare(name)) && !MAYBE_GROUP.test(bare(name)));
const isMinus = (name) => /^\s*\(?\s*[-–−]\s*\)?/.test(clean(name)) || /^ESTOQUES? FINA(L|IS)/.test(bare(name));
const isUpper = (name) => clean(name) === clean(name).toUpperCase();

// ------------------------------------------------------------------ colunas

/** "Jan", "jan/26", "Janeiro 2026", "01/2026", "30/11/2026" ou data do Excel → { m, y }. */
function monthCell(raw) {
    if (typeof raw === 'number') {
        if (!Number.isInteger(raw) || raw < 36526 || raw > 73415) return null; // datas de 2000 a 2100
        const d = new Date(Date.UTC(1899, 11, 30) + raw * 86400000);
        return { m: d.getUTCMonth() + 1, y: d.getUTCFullYear() };
    }
    const s = fold(raw).replace(/^(SALDO|VALOR|MOVIMENTO|REALIZADO|MES)( (DE|EM))?\s+/, '');
    if (!s || s.length > 24) return null;
    const year = (v) => (v === undefined ? null : Number(v.length === 2 ? `20${v}` : v));
    const word = s.match(/^([A-Z]{3,9})\.?(?:\s*(?:\/|-|DE|\s)\s*(\d{4}|\d{2}))?$/);
    if (word) {
        const m = MONTH_WORDS.findIndex((w) => word[1].startsWith(w)) + 1;
        return m > 0 && monthsIn(`${word[1]} 2020`).length === 1 ? { m, y: year(word[2]) } : null;
    }
    const numeric = s.match(/^(?:\d{1,2}\/)?(\d{1,2})[/-](20\d{2})$/) ?? s.match(/^(\d{1,2})\/(\d{2})$/);
    if (numeric && Number(numeric[1]) >= 1 && Number(numeric[1]) <= 12) return { m: Number(numeric[1]), y: year(numeric[2]) };
    return null;
}

const yearsIn = (s) => [...new Set(fold(s).match(/(?<!\d)20\d{2}(?!\d)/g) ?? [])];

/** Cabeçalho com dois ou mais meses lado a lado. */
function monthlyHeader(rows, filename) {
    for (let i = 0; i < Math.min(rows.length, 40); i++) {
        let found = Array.from(rows[i], (c, k) => ({ i: k, raw: c, ...monthCell(c) })).filter((c) => c.m);
        // Data do Excel é um número: "45.000" e "46.000" de venda não são meses. Só valem se andarem de mês em mês.
        const serial = found.filter((c) => typeof c.raw === 'number');
        if (serial.some((c, k) => k > 0 && !(c.raw - serial[k - 1].raw >= 28 && c.raw - serial[k - 1].raw <= 31))) found = found.filter((c) => typeof c.raw !== 'number');
        if (new Set(found.map((c) => `${c.y}-${c.m}`)).size < 2) continue;
        // O ano pode estar na linha de cima, no título ou no nome do arquivo.
        const above = (k) => { for (let c = k; c >= 0; c--) { const y = yearsIn(rows[i - 1]?.[c] ?? ''); if (y.length === 1) return Number(y[0]); } return null; };
        const title = yearsIn(rows.slice(0, i).map((r) => r.map(clean).join(' ')).join(' '));
        const file = yearsIn(filename);
        const stated = title.length === 1 ? Number(title[0]) : file.length === 1 ? Number(file[0]) : null;
        const columns = found.map((c) => {
            const y = c.y ?? above(c.i) ?? stated;
            return { cells: [c.i], month: `${y ?? new Date().getFullYear()}-${pad(c.m)}`, sure: Boolean(y) };
        });
        if (new Set(columns.map((c) => c.month)).size < columns.length) fail('O mesmo mês aparece em mais de uma coluna, e não dá para saber qual usar. Deixe uma coluna para cada mês e tente de novo.');
        return { start: i + 1, columns, notes: [] };
    }
    return null;
}

const IGNORED = /%|\bA\.?[VH]\.?\b|PERCENT|ACUMULAD|ANTERIOR|ORCAD|PREVIST|\bMETA\b|VARIAC|DIFERENC|\bNOTA\b|^COD|CLASSIF|MEDIA/;

/** Um período só: uma coluna de valores, ou a escada de contas e totais. */
function singleColumn(rows, filename) {
    const value = (v) => (typeof v === 'string' && /%\s*$/.test(v) ? null : parseValue(v));
    const isLine = (r) => r.some(isText) && r.some((c, i) => i > r.findIndex(isText) && value(c) !== null && clean(c) !== '');
    let start = rows.findIndex((r, i) => isLine(r) && rows.slice(i, i + 12).filter(isLine).length >= Math.min(4, rows.filter(isLine).length));
    if (start < 0) return null;
    // O primeiro grupo pode ser só um título ("RECEITA BRUTA"), sem valor na linha.
    while (start > 0 && rows[start - 1].filter((c) => clean(c)).length === 1 && roleOf(clean(rows[start - 1].find(isText) ?? ''))?.strong) start--;
    const head = rows.slice(Math.max(0, start - 3), start);
    const body = rows.slice(start).filter(isLine);
    const width = Math.max(...body.map((r) => r.length));
    const title = (i) => head.map((r) => fold(r[i])).filter((t) => t.length < 40).join(' ');
    let columns = [...Array(width).keys()].filter((i) => {
        const filled = body.filter((r) => clean(r[i]) !== '');
        return filled.length > 0 && filled.filter((r) => value(r[i]) !== null).length >= filled.length * 0.8
            && !body.every((r) => clean(r[i]) === '' || (i < r.findIndex(isText))) && !IGNORED.test(title(i)) && !/^\s*[\d.,]+\s*%/.test(String(body.find((r) => clean(r[i]))?.[i]));
    });
    if (columns.length === 0) return null;
    const notes = [];
    if (columns.length > 1) {
        const years = columns.map((i) => ({ i, y: yearsIn(title(i)) })).filter((c) => c.y.length === 1);
        const both = body.filter((r) => { const v = columns.map((i) => value(r[i])).filter((x) => x); return v.length > 1 && new Set(v.map((x) => cents(Math.abs(x)))).size > 1; });
        /** Escada: a conta numa coluna e, na última do grupo, o total na coluna seguinte. */
        const isStair = () => {
            let open = 0;
            let right = 0;
            let wrong = 0;
            for (const r of body) {
                const [first, ...rest] = columns.map((i) => value(r[i]));
                const total = rest.find((x) => x !== null) ?? null;
                if (first === null) { open = 0; continue; }
                open += cents(first);
                if (total === null) continue;
                if (Math.abs(Math.abs(open) - Math.abs(cents(total))) <= 5) right++; else wrong++;
                open = 0;
            }
            return right > 0 && right >= wrong * 9;
        };
        const named = columns.filter((i) => /ATUAL|\bMES\b|PERIODO|\bVALOR|REALIZAD/.test(title(i)));
        if (both.length <= body.length * 0.05 || isStair()) { /* vale o primeiro valor da linha */ } else if (years.length === columns.length) {
            const last = [...years].sort((a, b) => Number(b.y[0]) - Number(a.y[0]))[0];
            columns = [last.i];
            notes.push(`O arquivo compara anos. Usei a coluna de ${last.y[0]}.`);
        } else if (named.length === 1) columns = named;
        else fail('Achei mais de uma coluna de valores e não dá para saber qual é a do mês. Deixe só ela, ou uma coluna para cada mês, e tente de novo.');
    }
    const stated = columns.flatMap((i) => head.map((r) => monthCell(r[i]))).find((c) => c?.y);
    const period = stated && !head.some((r) => columns.some((i) => /\d{2}\/\d{2}\/\d{4}/.test(clean(r[i])))) ? { month: `${stated.y}-${pad(stated.m)}`, sure: true, notes: [] }
        : findPeriod(rows, start, filename, columns.map(title).join(' '));
    return { start, columns: [{ cells: columns, month: period.month, sure: period.sure }], notes: [...notes, ...period.notes] };
}

/** De que mês é a DRE de uma coluna só. Período de vários meses entra no último, com aviso. */
function findPeriod(rows, start, filename, title) {
    const top = `${rows.slice(0, start).map((r) => Array.from(r, fold).join(' ')).join('\n')}\n${title}`;
    const br = (m) => m.split('-').reverse().join('/');
    const whole = (from, to) => ({ month: to, sure: true, notes: [`O arquivo soma ${br(from)} a ${br(to)}. Sem os valores de cada mês, tudo entra em ${br(to)}. Se puder, exporte mês a mês.`] });
    const range = top.match(/(\d{2}\/\d{2}\/\d{4})\s*(?:A|ATE|-|–)\s*(\d{2}\/\d{2}\/\d{4})/);
    const months = monthsIn(range ? range[0] : top.replace(/(EMISSAO|EMITID\w*|IMPRESS\w*|\bDATA\b|\bHORA\b)[^\n]*/g, ''));
    if (months.length > 1) return whole(months[0], months.at(-1));
    if (months.length === 1) {
        if (range || !/\d{2}\/\d{2}\/20\d{2}/.test(top)) return { month: months[0], sure: true, notes: [] };
        return { month: months[0], sure: false, notes: [`O arquivo só traz a data final (${br(months[0])}). Se ele soma vários meses, tudo entra nesse mês.`] };
    }
    const file = fold(filename).replace(/_/g, ' ');
    const code = file.match(/(20\d{2})[-. ]?(0[1-9]|1[0-2])(?!\d)/) ?? file.match(/(?<!\d)(0[1-9]|1[0-2])[-. ]?(20\d{2})/);
    if (code) return { month: code[1].length === 4 ? `${code[1]}-${code[2]}` : `${code[2]}-${code[1]}`, sure: false, notes: [] };
    const named = monthsIn(file);
    if (named.length === 1) return { month: named[0], sure: false, notes: [] };
    const years = yearsIn(title).length === 1 ? yearsIn(title) : yearsIn(top);
    if (years.length === 1) return { ...whole(`${years[0]}-01`, `${years[0]}-12`), sure: false };
    return { month: null, sure: false, notes: [] };
}

// ------------------------------------------------------------------ linhas

function readLines(rows, layout) {
    const valueCells = new Set(layout.columns.flatMap((c) => c.cells));
    const firstValue = Math.min(...valueCells);
    const body = rows.slice(layout.start);
    const typeCol = [...Array(firstValue).keys()].find((i) => { const f = body.map((r) => fold(r[i])).filter(Boolean); return f.length > 2 && f.every((v) => /^[SATC]$/.test(v)) && new Set(f).size === 2; }) ?? -1;
    const valueOf = (r, column) => { const v = column.cells.map((i) => parseValue(r[i])).filter((x) => x !== null); return v.length === 0 ? null : v.find((x) => x !== 0) ?? 0; };

    const lines = [];
    body.forEach((r, k) => {
        const at = r.findIndex((c, i) => i < firstValue && i !== typeCol && isText(c));
        if (at < 0) return;
        const codeCell = r.slice(0, at).find((c, i) => i !== typeCol && isCode(c));
        const both = clean(r[at]).match(CODE_AND_NAME);
        const values = layout.columns.map((c) => valueOf(r, c));
        lines.push({
            row: layout.start + k + 1, name: both ? clean(both[2]) : clean(r[at]), code: (codeCell !== undefined ? clean(codeCell) : both?.[1] ?? '').replace(/\.$/, ''),
            level: at * 100 + (typeof r[at] === 'string' ? r[at].length - r[at].trimStart().length : 0),
            type: typeCol >= 0 ? (/^[ST]$/.test(fold(r[typeCol])) && new Set(body.map((x) => fold(x[typeCol]))).has('A') ? 'total' : /^T$/.test(fold(r[typeCol])) ? 'total' : 'conta') : null,
            values: values.map((v) => v ?? 0), blank: values.every((v) => v === null),
        });
    });
    return lines;
}

const equal = (a, b, slack) => a.every((v, i) => Math.abs(Math.abs(cents(v)) - Math.abs(cents(b[i]))) <= slack);
const add = (a, b, sign = 1) => a.map((v, i) => v + sign * b[i]);
const isZero = (values) => values.every((v) => Math.abs(v) < 0.005);

const totalOf = (group, children, signOf = () => 1) => equal(children.reduce((a, c) => add(a, c.values, signOf(c)), group.values.map(() => 0)), group.values, 1 + children.length);
const asWritten = (group, children) => totalOf(group, children);
/** "Estoque inicial 300, Compras 400, (−) Estoque final 200" = 500: o sinal está só no nome. */
const byName = (group, children) => totalOf(group, children, (c) => (isMinus(c.name) ? -1 : 1));
/** Soma dos filhos, do jeito escrito ou com os "(−)" descontados: vale o que bater com o grupo. */
const matches = (group, children) => asWritten(group, children) || byName(group, children);

/** Liga cada linha ao grupo dela. Cada jeito devolve `parent` por linha; quem escolhe é `treeOf`. */
const HOW = {
    codigo(lines) {
        const coded = lines.filter((l) => l.code);
        if (coded.length < lines.filter((l) => !l.blank && !isResult(l.name)).length * 0.8 || !coded.some((l) => /[./-]/.test(l.code))) return null;
        const parts = (l) => { const p = l.code.split(/[./-]/).map((x) => x.replace(/^0+(?=\d)/, '')); while (p.length > 1 && /^0*$/.test(p.at(-1))) p.pop(); return p; };
        const byKey = new Map(coded.map((l) => [parts(l).join('.'), l]));
        return new Map(coded.map((l) => {
            const p = parts(l);
            for (let n = p.length - 1; n > 0; n--) { const up = byKey.get(p.slice(0, n).join('.')); if (up && up !== l) return [l, up]; }
            return [l, null];
        }));
    },
    recuo(lines) {
        if (new Set(lines.filter((l) => !isResult(l.name)).map((l) => l.level)).size < 2) return null;
        const parent = new Map();
        const open = [];
        for (const l of lines) {
            if (isResult(l.name)) { open.length = 0; continue; }
            while (open.length > 0 && open.at(-1).level >= l.level) open.pop();
            parent.set(l, open.at(-1) ?? null);
            open.push(l);
        }
        return parent;
    },
    soma(lines) {
        const parent = new Map();
        let stack = [];
        for (const l of [...lines].reverse()) {
            if (isResult(l.name)) { stack = []; continue; }
            parent.set(l, null);
            if (l.blank || isZero(l.values)) continue;
            for (let k = 1; k <= stack.length; k++) {
                const children = stack.slice(-k);
                if (!matches(l, children)) continue;
                const [only] = children;
                const heads = l.level < only.level || (isUpper(l.name) && !isUpper(only.name)) || fold(l.name) === fold(only.name)
                    || (roleOf(l.name)?.strong && !roleOf(only.name)?.strong);
                if (k === 1 && !heads) continue; // duas contas seguidas podem ter o mesmo valor
                for (const c of children) parent.set(c, l);
                stack.splice(-k);
                break;
            }
            stack.push(l);
        }
        return parent;
    },
};

function treeOf(lines) {
    let best = null;
    for (const [how, build] of Object.entries(HOW)) {
        const parent = build(lines);
        if (!parent) continue;
        const children = new Map();
        for (const [l, up] of parent) if (up && !l.blank) children.set(up, [...(children.get(up) ?? []), l]);
        const groups = [...children].filter(([g]) => !g.blank && !isZero(g.values));
        const fit = groups.length === 0 ? 0 : groups.filter(([g, list]) => matches(g, list)).length / groups.length;
        if (how === 'codigo' && groups.length > 0 && fit >= 0.6) return { parent, children };
        if (how === 'recuo' && fit >= 0.7) return { parent, children };
        best = { parent, children };
    }
    return best;
}

/** Grupos sem valor ("DESPESAS OPERACIONAIS" sozinho na linha): valem para as contas de baixo até o próximo total. */
function headings(lines) {
    const above = new Map();
    let open = [];
    let filled = false;
    for (const l of lines) {
        if (isResult(l.name)) { open = []; continue; }
        above.set(l, open);
        const heading = l.type === 'total' || (l.blank && l.name.length <= 70 && (roleOf(l.name) || MAYBE_GROUP.test(bare(l.name)) || (open.length > 0 && isUpper(l.name))));
        if (!heading) { if (!l.blank) filled = true; continue; }
        // Título logo abaixo de título é subgrupo; depois de contas, começa outro grupo.
        open = filled || open.length === 0 ? [...open.filter((g) => g.level < l.level && l.level > 0), l] : [...open.filter((g) => g.level <= l.level), l];
        filled = false;
    }
    return above;
}

// ------------------------------------------------------------------ linha do resultado

/** Os nomes que o próprio sistema usa: a planilha modelo e a DRE exportada daqui voltam sem dúvida nenhuma. */
const OWN = new Map([
    ...['SIMPLES', 'LUCRO_REAL'].flatMap((r) => structure(r)).filter((l) => l.kind === 'item' && l.id !== 'desp_nao_detalhadas').map((l) => [bare(l.label), l.id]),
    ...LINES.filter((l) => l.id !== 'capital').map((l) => [bare(l.label), l.id]),
]);

/** Valor com sinal de cada mês → débito e crédito, conforme o arquivo escreve as despesas. */
function setSides(leaves) {
    const out = (l) => ['deducao', 'custo', 'despesa'].includes(l.role);
    const known = leaves.filter(out);
    const negative = known.filter((l) => sum(l.values) < 0).length > known.length / 2;
    for (const l of leaves) {
        const reversal = l.role !== 'deducao' && isMinus(l.name) && /RECUPERAC|DEVOLUC|ESTORNO/.test(fold(l.name)) && !isMinus(l.path.at(-1)?.name ?? '');
        const sell = l.role === 'receita' || (!l.role && FINANCIAL_INCOME.test(fold(l.name)));
        l.free = !l.role && !negative && !sell;
        // Positivo = entrou (crédito).
        l.moves = l.values.map((v) => {
            if (sell) return isMinus(l.name) || (l.role === 'receita' && RETURNS.test(fold(l.name))) ? -Math.abs(v) : v;
            if (out(l)) return (negative ? v : -v) * (reversal && !negative ? -1 : 1);
            return negative ? v : -v;
        });
    }
}

// ------------------------------------------------------------------ leitura completa

/** Tem cara de DRE? Quem decide qual leitor usar é `file.js`. */
const looksLikeDre = (rows, filename) => Boolean(monthlyHeader(rows, filename))
    || /DEMONSTRA\w+ D[EO]S? RESULTADO|\bD\.?R\.?E\.?\b/.test(rows.slice(0, 15).map((r) => Array.from(r, fold).join(' ')).join('\n'))
    || /(^|[^A-Z])DRE([^A-Z]|$)/.test(fold(filename))
    || rows.filter((r) => r.some((c) => isText(c) && /LUCRO BRUTO|LIQUIDA|LUCRO LIQUIDO|LUCRO.*PREJUIZO|RESULTADO (OPERACIONAL|DO EXERCICIO|DO PERIODO|ANTES)/.test(fold(c)))).length >= 2;

/** @returns {Array} uma leitura por mês, no formato de balancete.read, com `lucro_arquivo` para conferir. */
function read(buffer, filename, rows = rowsOf(buffer)) {
    const layout = monthlyHeader(rows, filename) ?? singleColumn(rows, filename);
    if (!layout) fail('Não achei as contas da DRE neste arquivo. Ele precisa ter uma linha por conta, com o nome e o valor.');
    const lines = readLines(rows, layout);
    const { parent, children } = treeOf(lines) ?? { parent: new Map(), children: new Map() };
    for (const [group, list] of children) {
        if (group.blank || asWritten(group, list) || !byName(group, list)) continue;
        const flip = (l) => { l.values = l.values.map((v) => -v || 0); (children.get(l) ?? []).forEach(flip); };
        list.filter((c) => isMinus(c.name)).forEach(flip);
    }
    const titles = headings(lines);
    const pathOf = (l) => {
        const up = [];
        for (let p = parent.get(l); p; p = parent.get(p)) up.unshift(p);
        const root = up[0] ?? l;
        return [...(titles.get(root) ?? []).filter((g) => !up.includes(g) && g !== l), ...up];
    };

    if (lines.some((l) => ['ativo', 'passivo'].includes(roleOf(l.name)?.role))) fail('Este arquivo traz também o balanço (ativo e passivo). Exporte só a DRE, ou o balancete do mês com débito e crédito.');
    const leaves = [];
    const push = (l, values, extra = {}) => {
        const path = pathOf(l);
        leaves.push({ id: String(l.row), code: l.code, name: l.name, note: null, ...extra, values, path, parts: [''], top: l.code.split(/[./-]/)[0] || fold(path[0]?.name ?? '') });
    };
    for (const l of lines) {
        if (l.blank || isZero(l.values) || isResult(l.name)) continue;
        const own = children.get(l) ?? [];
        if (l.type === 'total' && lines.some((x) => x.type === 'conta')) continue;
        if (own.length === 0) { push(l, l.values); continue; }
        // O grupo vale mais que as contas dele: falta conta no arquivo, e o valor não pode sumir.
        if (matches(l, own)) continue;
        const total = own.reduce((a, c) => add(a, c.values), l.values.map(() => 0));
        const gap = l.values.map((v, i) => { const d = Math.abs(cents(v)) - Math.abs(cents(total[i])); return Math.abs(d) > 10 ? Math.sign(v || 1) * d / 100 : 0; });
        if (!isZero(gap)) push(l, gap, { id: `g${l.row}`, name: `${l.name} (diferença do grupo)`, path: [...pathOf(l), l], note: 'O total do grupo não é a soma das contas dele no arquivo.' });
    }
    // "Resultado financeiro" que só repete a soma das contas já lidas.
    const repeated = (l) => MAYBE_GROUP.test(bare(l.name)) && /^RESULTADO/.test(bare(l.name)) && leaves.some((x) => x !== l && /FINANCEIR/.test(fold(`${x.name} ${x.path.map((g) => g.name).join(' ')}`)));
    const used = leaves.filter((l) => !repeated(l));

    for (const l of used) {
        l.structural = structuralRole(l);
        // DRE não tem conta de saldo: "Estoque inicial" e "Fornecedores" aqui são custo ou despesa.
        if (['ativo', 'passivo', 'compensacao', 'encerramento'].includes(l.structural)) l.structural = null;
        l.debit = 1; l.credit = 0;
        const guess = l.structural ?? roleByName(l);
        l.role = ['ativo', 'passivo', 'compensacao', 'encerramento'].includes(guess) ? null : guess;
        if (/^RESULTADO|FINANCEIR/.test(bare(l.path.at(-1)?.name ?? '')) && FINANCIAL_INCOME.test(fold(l.name))) l.role = 'receita';
    }
    setSides(used);
    for (const l of used) {
        const net = sum(l.moves);
        const size = Math.abs(net) > 0.004 ? net : l.moves.find((v) => Math.abs(v) > 0.004) ?? 0;
        l.debit = size < 0 ? -size : 0;
        l.credit = size > 0 ? size : 0;
        if (!l.structural) l.structural = l.role;
    }
    if (used.length === 0) fail('Achei a DRE, mas todas as contas estão sem valor.');

    const placed = placeAccounts(used, (l) => { const id = OWN.get(bare(l.name)); return id ? { line: id, why: 'É o nome da linha no sistema' } : null; });
    for (const c of placed) if (c.linha === 'fora' || c.saldo) { c.linha = c.linha === 'fora' ? null : c.linha; c.saldo = false; c.conferir ||= !c.linha; }
    const byId = new Map(used.map((l) => [l.id, l]));
    const final = [...lines].reverse().find((l) => isResult(l.name) && !l.blank && /LUCRO|PREJUIZO|RESULTADO|SUPERAVIT|DEFICIT/.test(fold(l.name)) && !/BRUTO|OPERACIONAL|ANTES|FINANCEIR/.test(fold(l.name)));

    const head = rows.slice(0, layout.start);
    const base = {
        tipo: 'dre', confere: null, cnpj: head.flat().map(findCnpj).find(Boolean) ?? null,
        topo: head.map((r) => r.map(clean).filter(Boolean).join(' ')).join(' ').slice(0, 600),
    };
    return layout.columns.map((column, k) => {
        const contas = placed.map((c) => {
            const v = byId.get(c.id).moves[k];
            return { ...c, debito: v < 0 ? -v : 0, credito: v > 0 ? v : 0 };
        }).filter((c) => c.debito + c.credito > 0.004);
        const stated = final ? final.values[k] : null;
        const loss = final && /PREJUIZO|DEFICIT/.test(fold(final.name)) && !/LUCRO|SUPERAVIT/.test(fold(final.name));
        return { ...base, mes: column.month, mes_certo: column.sure, contas, avisos: [...layout.notes], lucro_arquivo: stated === null ? null : loss ? -Math.abs(stated) : stated };
    }).filter((r) => r.contas.length > 0);
}

module.exports = { read, looksLikeDre, monthCell };
