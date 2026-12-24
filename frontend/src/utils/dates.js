// Dias como texto "2026-12-24", iguais aos do servidor. Nunca viram Date com
// fuso: new Date('2026-12-24') seria dia 23 à noite no Brasil.
import { MONTHS_LONG } from './format';

const toUtc = (day) => Date.UTC(Number(day.slice(0, 4)), Number(day.slice(5, 7)) - 1, Number(day.slice(8, 10)));
const fromUtc = (ms) => new Date(ms).toISOString().slice(0, 10);

/** Hoje, no relógio da pessoa. */
export const today = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};
export const addDays = (day, n) => fromUtc(toUtc(day) + n * 86400000);
export const daysBetween = (a, b) => Math.round((toUtc(b) - toUtc(a)) / 86400000);

/** "05/01" ou, com ano, "05/01/2027" */
export const dayText = (day, { year = false } = {}) => (day ? `${day.slice(8, 10)}/${day.slice(5, 7)}${year ? `/${day.slice(0, 4)}` : ''}` : '');
/** "24 de dezembro" */
export const dayLong = (day) => `${Number(day.slice(8, 10))} de ${MONTHS_LONG[Number(day.slice(5, 7)) - 1]}`;
/** Em outro ano, o ano aparece: "05/01" hoje em 2026 e a conta em 2028 vira "05/01/2028". */
export const dayNear = (day, base) => dayText(day, { year: Math.abs(daysBetween(base, day)) > 300 });
