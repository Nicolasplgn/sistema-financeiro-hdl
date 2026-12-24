'use strict';

/** Extrato: o que entrou e saiu, com o saldo depois de cada linha. Função pura. */

const { toCents, fromCents } = require('./bills');

/**
 * opening   saldo no fim do dia anterior ao período
 * banks     bancos do extrato (todos da empresa, ou um só)
 * bills     contas pagas no período; transfers: transferências e acertos do período
 *
 * Um movimento só mexe no saldo se for do dia do saldo inicial do banco em diante: o que veio antes
 * já está dentro daquele saldo.
 */
function buildStatement({ opening, banks, bills, transfers, from, to }) {
    const byId = new Map(banks.map((b) => [String(b.id), b]));
    const counts = (bankId, day) => byId.has(String(bankId)) && day >= String(byId.get(String(bankId)).opening_date);
    const rows = [];
    for (const b of banks) {
        const day = String(b.opening_date);
        if (day >= from && day <= to) rows.push({ tipo: 'saldo_inicial', id: `s${b.id}`, dia: day, descricao: `Saldo inicial de ${b.name}`, banco: b.name, cents: toCents(b.opening_balance), conta: true, ordem: 0 });
    }
    for (const b of bills) {
        if (!byId.has(String(b.bank_account_id))) continue;
        rows.push({
            tipo: 'conta', id: `c${b.id}`, conta_id: b.id, dia: String(b.paid_date), descricao: b.description, categoria: b.category_name ?? null, parceiro: b.partner_name ?? null,
            banco: byId.get(String(b.bank_account_id)).name, cents: (b.type === 'REVENUE' ? 1 : -1) * toCents(b.paid_amount), conta: counts(b.bank_account_id, String(b.paid_date)), ordem: 1,
        });
    }
    for (const t of transfers) {
        const day = String(t.transfer_date);
        const cents = toCents(t.amount);
        const into = counts(t.to_account_id, day) ? cents : 0;
        const out = counts(t.from_account_id, day) ? cents : 0;
        const adjust = !t.from_account_id || !t.to_account_id;
        const inside = [t.from_account_id, t.to_account_id].filter((id) => id && byId.has(String(id)));
        if (inside.length === 0) continue;
        rows.push({
            tipo: adjust ? 'acerto' : 'transferencia', id: `t${t.id}`, transferencia_id: t.id, dia: day,
            descricao: t.description || (adjust ? 'Acerto de saldo' : 'Transferência'),
            banco: adjust ? byId.get(String(inside[0])).name : `${t.from_name} para ${t.to_name}`,
            // Entre dois bancos do mesmo extrato, o total não muda.
            cents: into - out, valor_movido: fromCents(cents), conta: into + out > 0, ordem: 1,
        });
    }
    rows.sort((a, b) => (a.dia < b.dia ? -1 : a.dia > b.dia ? 1 : a.ordem - b.ordem));
    let running = toCents(opening);
    const total = { entrou: 0, saiu: 0, saldos_iniciais: 0 };
    const linhas = rows.map(({ cents, ordem: _ordem, conta, ...r }) => {
        if (conta) {
            running += cents;
            if (r.tipo === 'saldo_inicial') total.saldos_iniciais += cents;
            else if (cents > 0) total.entrou += cents;
            else total.saiu -= cents;
        }
        return { ...r, valor: fromCents(cents), mexe_no_saldo: conta, saldo: fromCents(running) };
    });
    // Sempre: inicial + saldos_iniciais + entrou − saiu = final.
    return { inicial: fromCents(toCents(opening)), ...Object.fromEntries(Object.entries(total).map(([k, c]) => [k, fromCents(c)])), final: fromCents(running), linhas };
}

module.exports = { buildStatement };
