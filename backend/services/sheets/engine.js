'use strict';

/**
 * Cadastro por planilha, igual para todos os tipos: lê as abas, liga cada linha
 * ao que já existe e diz o que vai mudar. Nada é gravado aqui, e nada é apagado
 * por estar fora da planilha: linha que sumiu e célula vazia não mexem em nada.
 */

const crypto = require('crypto');
const { cnpjKey } = require('../../lib/cnpj');
const { parseValue, fold } = require('../import/balancete');
const { HttpError } = require('../../lib/http');

const CODE = 'Código (não mexa)';
const MAX_ROWS = 5000;
const SKIP = /^(INSTRUC|EXEMPLO|LEIA|LISTAS?$)/;
const NUMERIC = new Set(['valor', 'percentual', 'quantidade']);

const key = (v) => fold(v).replace(/[^A-Z0-9]+/g, ' ').trim();
/**
 * Itens de `list` cuja chave é `wanted`. O índice é montado uma vez por lista: comparar cada
 * linha com cada cadastro prenderia o servidor, para todo mundo, com poucos milhares de cada.
 */
const indexes = new WeakMap();
function lookup(list, name, keysOf, wanted) {
    if (!indexes.has(list)) indexes.set(list, new Map());
    const byName = indexes.get(list);
    if (!byName.has(name)) {
        const at = new Map();
        for (const item of list) for (const k of new Set([keysOf(item)].flat())) { if (at.has(k)) at.get(k).push(item); else at.set(k, [item]); }
        byName.set(name, at);
    }
    return byName.get(name).get(wanted) ?? [];
}
const titleKey = (v) => key(String(v ?? '').replace(/\*/g, ''));
const brDay = (d) => (d ? String(d).slice(0, 10).split('-').reverse().join('/') : '');

/** Data do Excel (número), "05/01/2026" ou "2026-01-05" → "2026-01-05"; null se não for data. */
function parseDay(v) {
    if (typeof v === 'number') {
        if (!(v >= 18264 && v <= 73415)) return null; // 1950 a 2100; célula estragada chega como NaN
        return new Date(Date.UTC(1899, 11, 30) + Math.floor(v) * 86400000).toISOString().slice(0, 10);
    }
    const s = String(v).trim();
    const br = s.match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/);
    const iso = s.match(/^(\d{4})-(\d{2})-(\d{2})/);
    const [y, m, d] = br ? [br[3], br[2], br[1]] : iso ? iso.slice(1) : [];
    if (!y) return null;
    const date = new Date(Date.UTC(Number(y), Number(m) - 1, Number(d)));
    return date.getUTCMonth() === Number(m) - 1 && date.getUTCDate() === Number(d) ? date.toISOString().slice(0, 10) : null;
}

/** Valor de uma célula conforme o tipo da coluna. Erro = frase que a pessoa entende. */
function readCell(raw, column, choices) {
    const s = String(raw ?? '').trim();
    if (s === '') return { value: undefined };
    if (NUMERIC.has(column.type)) {
        const n = typeof raw === 'number' ? raw : parseValue(raw);
        if (n === null || !Number.isFinite(n)) return { error: `${column.title}: "${s.slice(0, 40)}" não é um número.` };
        if (n < 0) return { error: `${column.title} não pode ser negativo.` };
        if (n > (column.type === 'percentual' ? 100 : 1e11)) return { error: `${column.title}: ${column.type === 'percentual' ? 'o percentual vai até 100.' : 'este valor é grande demais.'}` };
        const value = Number(n.toFixed(column.decimals ?? 2));
        // Célula formatada como "%" chega como 0,05.
        const note = column.type === 'percentual' && value > 0 && value < 1 ? `${column.title} de ${String(value).replace('.', ',')}%: se for ${Math.round(value * 10000) / 100}%, escreva ${Math.round(value * 10000) / 100}.` : null;
        return { value, note };
    }
    if (column.type === 'data') {
        const day = parseDay(raw);
        return day ? { value: day } : { error: `${column.title}: "${s.slice(0, 40)}" não é uma data. Escreva como 05/01/2026.` };
    }
    if (column.type === 'escolha') {
        const [found] = lookup(choices, 'escolha', (c) => [key(c.label), key(c.value)], key(s));
        return found ? { value: found.value } : { error: `${column.title}: "${s.slice(0, 60)}" não está na lista.` };
    }
    if (column.type === 'cnpj') {
        // O Excel transforma CNPJ em número e perde o zero da frente.
        const digits = typeof raw === 'number' ? String(raw).padStart(raw > 99999999999 ? 14 : 11, '0') : s;
        return cnpjKey(digits).length === 14 || (column.cpf && cnpjKey(digits).length === 11) ? { value: digits.slice(0, 30) } : { error: `${column.title}: "${s.slice(0, 30)}" não tem o tamanho certo.` };
    }
    return { value: s.slice(0, column.max ?? 150) };
}

/** Acha a linha de títulos: a que mais combina com as colunas do modelo. */
function findHeader(rows, columns) {
    const titles = new Map(columns.flatMap((c) => [[titleKey(c.title), c.key], ...(c.also ?? []).map((t) => [titleKey(t), c.key])]));
    titles.set(titleKey(CODE), 'codigo');
    let best = null;
    rows.slice(0, 15).forEach((r, index) => {
        const at = new Map();
        r.forEach((cell, i) => { const k = titles.get(titleKey(cell)); if (k && !at.has(k)) at.set(k, i); });
        const hits = [...at.keys()].filter((k) => k !== 'codigo').length;
        if (hits >= Math.min(2, columns.length) && hits > (best?.hits ?? 0)) best = { index, at, hits };
    });
    return best;
}

/** Abas do arquivo → linhas por aba do modelo. */
function readTabs(sheets, tabs, choices) {
    const usable = sheets.filter((s) => !SKIP.test(fold(s.nome)));
    const found = tabs.map((tab) => {
        const named = usable.find((s) => key(s.nome) === key(tab.name));
        const sheet = named ?? (tabs.length === 1 ? usable.find((s) => findHeader(s.linhas, tab.columns)) : null);
        const header = sheet && findHeader(sheet.linhas, tab.columns);
        if (!header) return { tab, rows: [], missing: true };
        const rows = [];
        sheet.linhas.slice(header.index + 1).forEach((r, k) => {
            const cells = tab.columns.filter((c) => header.at.has(c.key)).map((c) => [c, r[header.at.get(c.key)]]);
            if (cells.every(([, v]) => String(v ?? '').trim() === '')) return;
            const row = { linha: header.index + k + 2, code: header.at.has('codigo') ? String(r[header.at.get('codigo')] ?? '').trim() : '', values: {}, errors: [], notes: [] };
            for (const [column, raw] of cells) {
                const { value, error, note } = readCell(raw, column, choices[column.key] ?? column.choices ?? []);
                if (error) row.errors.push(error);
                if (note) row.notes.push(note);
                if (value !== undefined) row.values[column.key] = value;
            }
            rows.push(row);
        });
        return { tab, rows, missing: false };
    });
    if (found.every((f) => f.missing)) throw new HttpError(400, `Não reconheci esta planilha. Baixe o modelo, preencha a aba "${tabs[0].name}" e envie de novo.`);
    if (found.reduce((a, f) => a + f.rows.length, 0) > MAX_ROWS) throw new HttpError(400, `A planilha tem mais de ${MAX_ROWS} linhas. Divida em arquivos menores.`);
    if (found.every((f) => f.rows.length === 0)) throw new HttpError(400, 'A planilha está sem nenhuma linha preenchida.');
    return found;
}

const sameValue = (a, b, type) => (NUMERIC.has(type) ? Math.abs(Number(a ?? 0) - Number(b ?? 0)) < 0.00005 : String(a ?? '').trim() === String(b ?? '').trim());

/**
 * Compara o arquivo com o banco.
 * @param kind   definição (kinds.js): cada aba traz `load`, `match` e, se precisar, `check`
 * @param ctx    { conn, user, company }
 * @returns {{ abas: Array, assinatura: string }} `abas[].linhas[]` = { linha, situacao, nome, mudancas, erros, avisos, id, values, changes }
 */
async function plan(kind, sheets, ctx) {
    const choices = kind.choices ? await kind.choices(ctx) : {};
    const state = { ...(kind.prepare ? await kind.prepare(ctx) : {}) };
    const abas = [];
    for (const { tab, rows } of readTabs(sheets, kind.tabs, choices)) {
        const existing = await tab.load(ctx, state);
        const byId = new Map(existing.map((e) => [String(e.id), e]));
        const taken = new Map();
        const linhas = [];
        for (const row of rows) {
            const errors = [...row.errors];
            let current = null;
            if (row.code) {
                current = byId.get(row.code) ?? null;
                if (!current) errors.push('O código desta linha não existe aqui. Apague o código para criar um cadastro novo.');
            } else if (errors.length === 0) {
                const found = tab.match(row.values, existing, state);
                if (found.length > 1) errors.push('Há mais de um cadastro igual a este no sistema. Baixe a planilha já preenchida, que traz o código de cada um.');
                [current] = found;
            }
            if (!current) for (const c of tab.columns) if (c.required && row.values[c.key] === undefined && !errors.some((e) => e.startsWith(c.title))) errors.push(`Falta preencher ${c.title}.`);
            const merged = { ...(current?.values ?? {}), ...row.values };
            if (errors.length === 0 && tab.check) errors.push(...((await tab.check(ctx, { values: merged, given: row.values, current, linha: row.linha }, state)) ?? []));
            const unique = current ? `#${current.id}` : tab.unique ? tab.unique(merged) : null;
            if (errors.length === 0 && unique) {
                if (taken.has(unique)) errors.push(`Repete a linha ${taken.get(unique)} desta aba.`);
                else taken.set(unique, row.linha);
            }
            // `refers`: a coluna só aponta para outro cadastro (nome ou modelo do mesmo produto), então não é mudança.
            // Achado pelo nome (sem código): "moinho" e "Moinho" são o mesmo, e o nome do cadastro fica como está.
            const found = (c) => !row.code && c.type === 'texto' && key(row.values[c.key]) === key(current.values[c.key]);
            const changes = current && !kind.onlyNew ? tab.columns.filter((c) => row.values[c.key] !== undefined && !c.refers && !sameValue(row.values[c.key], current.values[c.key], c.type) && !found(c)) : [];
            const show = (c, v) => (v === undefined || v === null || v === '' ? null : c.type === 'data' ? brDay(v) : c.type === 'escolha' ? (choices[c.key] ?? c.choices ?? []).find((x) => String(x.value) === String(v))?.label ?? v : v);
            const line = {
                linha: row.linha, id: current?.id ?? null, nome: tab.label(merged),
                situacao: errors.length > 0 ? 'erro' : !current ? 'novo' : changes.length === 0 ? 'igual' : 'muda',
                mudancas: changes.map((c) => ({ campo: c.title, tipo: c.type, de: show(c, current.values[c.key]), para: show(c, row.values[c.key]) })),
                erros: errors, avisos: row.notes, values: merged, changes: Object.fromEntries(changes.map((c) => [c.key, row.values[c.key]])),
            };
            if (errors.length === 0 && tab.accept) tab.accept(line, state);
            linhas.push(line);
        }
        abas.push({ id: tab.id, nome: tab.name, linhas });
    }
    // O que a pessoa viu. Se o cadastro mudar entre a prévia e o envio, a assinatura muda e a tela mostra de novo.
    const assinatura = crypto.createHash('sha1').update(JSON.stringify(abas.map((a) => a.linhas.map((l) => [a.id, l.linha, l.situacao, l.id, l.mudancas, l.situacao === 'novo' ? l.values : null, l.erros])))).digest('hex');
    return { abas, assinatura, state };
}

/** O que a tela mostra: sem os valores internos e com as contagens prontas. */
const preview = ({ abas, assinatura }) => ({
    assinatura,
    abas: abas.map((a) => {
        const count = (s) => a.linhas.filter((l) => l.situacao === s).length;
        return {
            id: a.id, nome: a.nome, novos: count('novo'), mudam: count('muda'), iguais: count('igual'), erros: count('erro'),
            linhas: a.linhas.filter((l) => l.situacao !== 'igual').slice(0, 500).map(({ linha, situacao, nome, mudancas, erros, avisos }) => ({ linha, situacao, nome, mudancas, erros, avisos })),
        };
    }),
});

/** Grava o que foi mostrado, tudo ou nada. */
async function apply(kind, planned, ctx) {
    let novos = 0;
    let mudados = 0;
    for (const tab of kind.tabs) {
        const aba = planned.abas.find((a) => a.id === tab.id);
        for (const l of aba?.linhas ?? []) {
            try {
                if (l.situacao === 'novo') { const id = await tab.insert(ctx, l.values, planned.state); if (tab.saved) tab.saved(l, id, planned.state); novos++; }
                if (l.situacao === 'muda') { await tab.update(ctx, l.id, l.changes, l.values, planned.state); mudados++; }
            } catch (e) {
                if (e.status) throw new HttpError(e.status, `${tab.name}, linha ${l.linha}: ${e.message}`);
                throw e;
            }
        }
    }
    if (kind.after && novos + mudados > 0) await kind.after(ctx);
    return { novos, mudados };
}

module.exports = { plan, preview, apply, parseDay, readCell, lookup, key, CODE };
