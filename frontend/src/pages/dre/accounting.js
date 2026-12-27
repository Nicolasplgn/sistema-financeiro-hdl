import { pct } from '../../utils/format';

/** Formato contábil: negativos entre parênteses, zero como traço. */
export const acc = (v) => {
  if (v === null || v === undefined || Math.abs(v) < 0.005) return '–';
  const s = Math.abs(v).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  return v < 0 ? `(${s})` : s;
};
export const accPct = (v) => (v === null || v === undefined || !Number.isFinite(v) || Math.abs(v) < 0.05 ? '–' : v < 0 ? `(${pct(-v, 1)})` : pct(v, 1));

/** "(−) DEDUÇÕES DA RECEITA BRUTA" → "Deduções da receita bruta", para títulos. */
export const plain = (label) => {
  const text = label.replace(/^\([^)]*\)\s*/, '');
  // Sigla sozinha (CSLL, PIS) fica como está.
  if (text !== text.toUpperCase() || /^\S{1,6}$/.test(text)) return text;
  return text.charAt(0) + text.slice(1).toLowerCase().replace(/\bir\b/, 'IR').replace(/\bcsll\b/, 'CSLL').replace(/\(ebit\)/, '(EBIT)').replace('(cpv / cmv / csp)', '(CPV, CMV, CSP)');
};
