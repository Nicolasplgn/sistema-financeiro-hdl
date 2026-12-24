'use strict';

/** Leituras do detalhamento (conta por conta) de um conjunto de meses. Funções puras. */

const { num } = require('../../lib/http');
const { detailColumn, fixMojibake } = require('../dre/engine');

const fold = (s) => String(s ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toUpperCase().trim();

/** Soma as contas de mesmo nome e categoria, da maior para a menor. */
function groupAccounts(details) {
    const groups = new Map();
    for (const d of details) {
        const nome = fixMojibake(d.description || d.category_name || 'Sem descrição');
        const key = `${fold(nome)}|${fold(d.category_name)}|${d.type}`;
        const g = groups.get(key) ?? { nome, categoria: d.category_name ?? null, linha: d.dre_line ?? null, tipo: d.type, cents: 0 };
        g.cents += Math.round(num(d.amount) * 100);
        groups.set(key, g);
    }
    return [...groups.values()].sort((a, b) => b.cents - a.cents).map(({ cents, ...g }) => ({ ...g, total: cents / 100 }));
}

/** Os maiores clientes (REVENUE) ou fornecedores (EXPENSE). */
function rankPartners(details, type, limit = 5) {
    const groups = new Map();
    for (const d of details) {
        if (d.type !== type || !d.partner_id || !d.partner_name) continue;
        const g = groups.get(String(d.partner_id)) ?? { nome: d.partner_name, cents: 0 };
        g.cents += Math.round(num(d.amount) * 100);
        groups.set(String(d.partner_id), g);
    }
    return [...groups.values()].sort((a, b) => b.cents - a.cents).slice(0, limit).map((g) => ({ nome: g.nome, total: g.cents / 100 }));
}

/** Quanto das despesas do período tem conta por conta. */
function expenseCoverage(entries, details) {
    if (entries.length === 0) return null;
    const byEntry = new Map();
    for (const d of details) {
        if (d.type !== 'EXPENSE' || detailColumn(d) !== 'expenses_total') continue;
        byEntry.set(String(d.entry_id), (byEntry.get(String(d.entry_id)) ?? 0) + num(d.amount));
    }
    let detailed = 0;
    let total = 0;
    const missing = new Set();
    for (const e of entries) {
        const expected = num(e.expenses_total);
        const got = Math.min(byEntry.get(String(e.id)) ?? 0, expected);
        total += expected;
        detailed += got;
        if (expected > 0 && got < 0.9 * expected) missing.add(String(e.period_start).slice(0, 7));
    }
    return { percentual: total > 0 ? (detailed / total) * 100 : null, meses_sem_detalhe: [...missing].sort() };
}

module.exports = { groupAccounts, rankPartners, expenseCoverage };
