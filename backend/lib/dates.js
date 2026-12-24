'use strict';

/**
 * Datas como texto ("2027-01-05" e "2027-01"). Nada de `new Date('2027-01-05')`:
 * o JavaScript lê como meia-noite de Londres e, no Brasil, o dia volta um.
 */

const { HttpError } = require('./http');

const pad = (n) => String(n).padStart(2, '0');

/** Hoje no relógio do servidor. */
const todayKey = (d = new Date()) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

const toUtc = (day) => Date.UTC(Number(day.slice(0, 4)), Number(day.slice(5, 7)) - 1, Number(day.slice(8, 10)));
const fromUtc = (ms) => new Date(ms).toISOString().slice(0, 10);

const addDays = (day, n) => fromUtc(toUtc(day) + n * 86400000);
const daysBetween = (from, to) => Math.round((toUtc(to) - toUtc(from)) / 86400000);

/** "2026-11" + 2 → "2027-01" */
const addMonths = (month, n) => {
    const total = Number(month.slice(0, 4)) * 12 + Number(month.slice(5, 7)) - 1 + n;
    return `${Math.floor(total / 12)}-${pad((total % 12) + 1)}`;
};
const monthsBetween = (from, to) => (Number(to.slice(0, 4)) - Number(from.slice(0, 4))) * 12 + Number(to.slice(5, 7)) - Number(from.slice(5, 7));

const lastDayOf = (month) => new Date(Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5, 7)), 0)).getUTCDate();
/** Dia 31 em fevereiro vira 28 (ou 29), sem mudar o dia dos meses seguintes. */
const dayInMonth = (month, day) => `${month}-${pad(Math.min(day, lastDayOf(month)))}`;

const isDay = (v) => /^20\d{2}-(0[1-9]|1[0-2])-\d{2}$/.test(v) && Number(v.slice(8)) >= 1 && Number(v.slice(8)) <= lastDayOf(v.slice(0, 7));

/** Data vinda da tela; qualquer outra coisa é erro 400. */
const dayKey = (v, label = 'a data') => {
    const day = String(v ?? '').slice(0, 10);
    if (!isDay(day)) throw new HttpError(400, `Informe ${label}.`);
    return day;
};

const brDay = (day) => `${day.slice(8, 10)}/${day.slice(5, 7)}/${day.slice(0, 4)}`;

module.exports = { todayKey, addDays, daysBetween, addMonths, monthsBetween, lastDayOf, dayInMonth, isDay, dayKey, brDay };
