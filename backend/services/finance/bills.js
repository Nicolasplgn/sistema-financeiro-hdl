'use strict';

/**
 * Regras das contas a pagar e a receber. Funções puras: quem busca e grava no
 * banco são as rotas (routes/cash.js) e o carregador dos meses (months.js).
 *
 * Uma conta tem duas datas que não se misturam:
 *   competence (mês a que pertence) → em que mês ela entra no resultado
 *   paid_date  (dia do pagamento)   → em que dia ela mexe no caixa
 */

const { num } = require('../../lib/http');
const { addDays, addMonths, dayInMonth, daysBetween, monthsBetween } = require('../../lib/dates');
const { lineOrFallback } = require('./lines');

// Contas em centavos inteiros: somar 0,1 + 0,2 em real quebrado erra na última casa.
const toCents = (v) => Math.round(num(v) * 100);
const fromCents = (c) => c / 100;

/** Parcelas: divide em partes iguais e deixa os centavos que sobram na última. */
function planInstallments({ total, count, firstDue }) {
    const cents = toCents(total);
    const each = Math.floor(cents / count);
    const day = Number(firstDue.slice(8, 10));
    return Array.from({ length: count }, (_, i) => ({
        installment: i + 1,
        // Sempre a partir do dia combinado: 31/01, 28/02, 31/03 (e não 28/03).
        due_date: i === 0 ? firstDue : dayInMonth(addMonths(firstDue.slice(0, 7), i), day),
        amount: fromCents(i === count - 1 ? cents - each * (count - 1) : each),
    }));
}

/** Próximas ocorrências de uma conta mensal: as que ainda não foram geradas, até `until` (mês). */
function planMonthly(series, until) {
    const first = String(series.first_month).slice(0, 7);
    const last = series.last_month ? String(series.last_month).slice(0, 7) : null;
    const from = series.generated_until ? addMonths(String(series.generated_until).slice(0, 7), 1) : first;
    const out = [];
    for (let month = from; month <= until && (!last || month <= last); month = addMonths(month, 1)) {
        out.push({
            installment: monthsBetween(first, month) + 1,
            due_date: dayInMonth(month, Number(series.due_day)),
            competence: addMonths(month, Number(series.competence_offset) || 0),
        });
    }
    return out;
}

/** Primeiro mês em que o dia combinado ainda não passou. */
const nextMonthFor = (today, day) => (dayInMonth(today.slice(0, 7), day) >= today ? today.slice(0, 7) : addMonths(today.slice(0, 7), 1));

/**
 * Pagou com juros ou com desconto: a diferença não muda a conta, vira despesa ou
 * receita financeira no mês em que o dinheiro se mexeu.
 */
function settlement(bill) {
    if (!bill.paid_date || bill.paid_amount === null || bill.paid_amount === undefined) return null;
    const diff = toCents(bill.paid_amount) - toCents(bill.amount);
    if (diff === 0) return null;
    const out = bill.type === 'EXPENSE';
    const expense = out ? diff > 0 : diff < 0;
    const label = out ? (diff > 0 ? 'Juros e multas pagos' : 'Descontos obtidos') : (diff > 0 ? 'Juros recebidos' : 'Descontos concedidos');
    return {
        month: String(bill.paid_date).slice(0, 7),
        type: expense ? 'EXPENSE' : 'REVENUE',
        dre_line: expense ? 'desp_financeiras' : 'rec_financeiras',
        amount: Math.abs(diff),
        label,
    };
}

/**
 * Contas → meses no formato de monthly_entries, para toda tela usar os mesmos
 * cálculos. Um mês só nasce das contas quando:
 *   - ninguém digitou nem importou os totais dele (`typed`);
 *   - já chegou (as mensais ficam criadas um ano à frente);
 *   - não é anterior ao mês em que a empresa começou a usar o Caixa (`starts`),
 *     senão uma conta antiga avulsa faria um mês vazio parecer lançado.
 *
 * bills: linhas com category_name, dre_line e partner_name
 * starts: Map(company_id → 'AAAA-MM'); typed: Set('company|AAAA-MM')
 */
function monthsFromBills({ bills, starts, typed = new Set(), today, from = '0000-00', to = '9999-99' }) {
    const current = today.slice(0, 7);
    const months = new Map();
    const add = (companyId, month, detail) => {
        const start = starts.get(String(companyId));
        if (!start || month < start || month > current || month < from || month > to || typed.has(`${companyId}|${month}`)) return;
        const key = `${companyId}|${month}`;
        if (!months.has(key)) months.set(key, { company_id: companyId, month, cents: {}, detalhes: [], bills: 0 });
        const m = months.get(key);
        const { column } = lineOrFallback(detail.type, detail.dre_line);
        if (column) m.cents[column] = (m.cents[column] || 0) + detail.cents;
        m.detalhes.push(detail);
        if (detail.bill) m.bills += 1;
    };
    for (const b of bills) {
        const partner = { partner_id: b.partner_id ?? null, partner_name: b.partner_name ?? null };
        const line = lineOrFallback(b.type, b.dre_line).id;
        // Na DRE a conta aparece pela categoria ("Aluguel"), não pelo nome de cada cobrança.
        add(b.company_id, String(b.competence).slice(0, 7), { bill: true, type: b.type, dre_line: line, cents: toCents(b.amount), description: b.category_name || b.description, category_name: b.category_name ?? null, ...partner });
        const s = settlement(b);
        if (s) add(b.company_id, s.month, { bill: false, type: s.type, dre_line: s.dre_line, cents: s.amount, description: s.label, category_name: s.label, partner_id: null, partner_name: null });
    }
    return [...months.values()]
        // Só dinheiro de sócio ou de banco não faz um mês de resultado.
        .filter((m) => Object.keys(m.cents).length > 0)
        .sort((a, b) => (a.month < b.month ? -1 : a.month > b.month ? 1 : 0))
        .map((m) => {
            const id = `contas:${m.company_id}:${m.month}`;
            return {
                id,
                company_id: m.company_id,
                period_start: `${m.month}-01`,
                origem: 'contas',
                parcial: m.month === current,
                qtd_contas: m.bills,
                ...Object.fromEntries(Object.entries(m.cents).map(([k, c]) => [k, fromCents(c)])),
                detalhes: m.detalhes.map(({ cents, bill: _bill, ...d }) => ({ ...d, entry_id: id, amount: fromCents(cents) })),
            };
        });
}

/**
 * Quanto vai ter no caixa, dia a dia. Regras combinadas:
 *   - o que está atrasado a pagar sai hoje;
 *   - o que está atrasado a receber NÃO entra: só conta quando o dinheiro chegar.
 */
function forecast({ today, balance, bills, days = 30 }) {
    const end = addDays(today, days);
    const open = bills.filter((b) => !b.paid_date);
    const sum = (list) => fromCents(list.reduce((a, b) => a + toCents(b.amount), 0));
    const totals = (list) => ({ qtd: list.length, valor: sum(list) });
    const late = open.filter((b) => b.due_date < today);
    const next = open.filter((b) => b.due_date >= today && b.due_date <= end);
    const lateIn = late.filter((b) => b.type === 'REVENUE');
    const lateOut = late.filter((b) => b.type === 'EXPENSE');

    const perDay = Array.from({ length: days + 1 }, () => ({ in: 0, out: 0 }));
    for (const b of lateOut) perDay[0].out += toCents(b.amount);
    for (const b of next) perDay[daysBetween(today, b.due_date)][b.type === 'REVENUE' ? 'in' : 'out'] += toCents(b.amount);

    let running = toCents(balance);
    const dias = perDay.map((d, i) => {
        running += d.in - d.out;
        return { dia: addDays(today, i), entra: fromCents(d.in), sai: fromCents(d.out), saldo: fromCents(running) };
    });
    const menor = dias.reduce((low, d) => (d.saldo < low.saldo ? d : low));
    const falta = menor.saldo < 0 ? {
        desde: dias.find((d) => d.saldo < 0).dia,
        valor: -menor.saldo,
        cobrar_resolve: toCents(menor.saldo) + toCents(sum(lateIn)) >= 0,
    } : null;
    return {
        dias,
        menor: { dia: menor.dia, saldo: menor.saldo },
        falta,
        receber: totals(next.filter((b) => b.type === 'REVENUE')),
        pagar: totals(next.filter((b) => b.type === 'EXPENSE')),
        atrasado: { receber: totals(lateIn), pagar: totals(lateOut) },
    };
}

module.exports = { toCents, fromCents, planInstallments, planMonthly, nextMonthFor, settlement, monthsFromBills, forecast };
