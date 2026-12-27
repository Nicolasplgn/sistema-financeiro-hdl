const isNumber = (v) => typeof v === 'number' && Number.isFinite(v);
const asNumber = (v) => (isNumber(v) ? v : Number.isFinite(Number(v)) && v !== null && v !== '' ? Number(v) : null);

/** Número em português. O que arredonda para zero perde o sinal: nada de "-0,00". */
const br = (n, options) => {
  const text = n.toLocaleString('pt-BR', options);
  return n > 0 || /[1-9]/.test(text) ? text : (0).toLocaleString('pt-BR', options);
};

/** R$ 1.234,56 — "—" quando não há valor (o #DIV/0! das planilhas). */
export const brl = (value, digits = 2) => {
  const n = asNumber(value);
  return n === null ? '—' : br(n, { style: 'currency', currency: 'BRL', minimumFractionDigits: digits, maximumFractionDigits: digits });
};

/** 1.234,56 (sem "R$"), para colunas de planilha. */
export const money = (value, digits = 2) => {
  const n = asNumber(value);
  return n === null ? '—' : br(n, { minimumFractionDigits: digits, maximumFractionDigits: digits });
};

/** 12,34% */
export const pct = (value, digits = 2) => {
  const n = asNumber(value);
  return n === null ? '—' : `${br(n, { minimumFractionDigits: digits, maximumFractionDigits: digits })}%`;
};

/** 12% ou 1,65% (sem zeros sobrando), para textos corridos. */
export const pctShort = (value, max = 2) => {
  const n = asNumber(value);
  return n === null ? '—' : `${br(n, { maximumFractionDigits: max })}%`;
};

/** 1.234,5 */
export const qty = (value, digits = 1) => {
  const n = asNumber(value);
  return n === null ? '—' : br(n, { minimumFractionDigits: digits, maximumFractionDigits: digits });
};

/** R$ 12,3 mil / R$ 1,2 mi — para eixos e cartões. */
export const brlShort = (value) => {
  const n = asNumber(value);
  if (n === null) return '—';
  const abs = Math.abs(n);
  if (abs >= 1e6) return `R$ ${br(n / 1e6, { maximumFractionDigits: 1 })} mi`;
  if (abs >= 1e3) return `R$ ${br(n / 1e3, { maximumFractionDigits: 1 })} mil`;
  return brl(n);
};

/** Aceita "1.234,56", "1234.56", "12%" ou número; vazio vira 0. */
export const toNumber = (value) => {
  if (isNumber(value)) return value;
  const text = String(value ?? '').replace(/R\$|%|\s/g, '').trim();
  if (text === '') return 0;
  const normalized = text.includes(',') ? text.replace(/\./g, '').replace(',', '.') : text;
  const n = parseFloat(normalized);
  return Number.isFinite(n) ? n : 0;
};

/** Valor do banco → texto para editar ("12.5" → "12,5"). */
export const toInput = (value) => {
  if (value === null || value === undefined || value === '') return '';
  const n = Number(value);
  return Number.isFinite(n) ? String(n).replace('.', ',') : '';
};

/** "2026-03" → "mar/2026" */
export const monthLabel = (key) => {
  if (!key) return '';
  const [y, m] = String(key).split('-').map(Number);
  if (!y || !m) return key;
  return `${new Date(y, m - 1, 1).toLocaleDateString('pt-BR', { month: 'short' }).replace('.', '')}/${y}`;
};

export const MONTHS_SHORT = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'];

export const REGIME_LABEL = {
  LUCRO_REAL: 'Lucro Real',
  LUCRO_PRESUMIDO: 'Lucro Presumido',
  SIMPLES: 'Simples Nacional',
};

/** Texto para os resultados sem preço (status devolvido pelo backend). */
export const STATUS_LABEL = {
  SEM_BASE: 'Falta a meta ou o rateio',
  SEM_CUSTO: 'Falta a ficha técnica',
  INVIAVEL: 'Encargos passam de 100%',
};

export const MONTHS_LONG = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];

/** "2026-03" → "março de 2026" (ou "Março de 2026"). */
export const monthName = (key, { capital = false, year = true } = {}) => {
  const [y, m] = String(key ?? '').split('-').map(Number);
  if (!y || !m) return '';
  const text = MONTHS_LONG[m - 1] + (year ? ` de ${y}` : '');
  return capital ? text.charAt(0).toUpperCase() + text.slice(1) : text;
};

/** "2026-03" + 1 → "2026-04" */
export const shiftMonth = (key, delta) => {
  const [y, m] = key.split('-').map(Number);
  const d = new Date(y, m - 1 + delta, 1);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
};

/** Mês atual no relógio da pessoa: "2026-12". */
export const currentMonth = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
};

/** R$ sem centavos, para títulos e resumos. */
export const brl0 = (value) => brl(value, 0);

const SIGLAS = new Set(['B2B', 'B2C', 'PF', 'PJ', 'PR', 'SC', 'SP', 'RS', 'RJ', 'MG', 'MT', 'MS', 'GO', 'DF', 'BA', 'CE', 'PE', 'CIF', 'FOB', 'NF', 'CMV', 'CPV', 'CSP', 'ICMS', 'IPI', 'ISS', 'PIS', 'COFINS', 'IRPJ', 'CSLL', 'IRRF', 'INSS', 'FGTS', 'DIFAL', 'IPTU', 'IPVA', 'IOF', 'RH', 'TI', 'EPI', 'CLT']);

/** "VENDAS B2B DENTRO DO PR" → "Vendas B2B dentro do PR". Só mexe em textos todos em maiúsculas. */
export const calmCase = (text) => {
  const value = String(text ?? '').trim();
  if (!value || value !== value.toUpperCase()) return value;
  const words = value.split(/\s+/).map((w) => (SIGLAS.has(w) || /\d/.test(w) ? w : w.toLowerCase()));
  const out = words.join(' ');
  return out.charAt(0).toUpperCase() + out.slice(1);
};

/** Nome curto do canal de venda: "Vendas B2B dentro do PR" → "B2B dentro do PR". */
export const channelLabel = (channel) => {
  const name = calmCase(channel?.name);
  const short = name.replace(/^vendas\s+/i, '');
  return short ? short.charAt(0).toUpperCase() + short.slice(1) : name;
};

/** Nome do modelo: código quando existe; senão, o nome. */
export const modelLabel = (product) => product?.sku || product?.name || '';

/** CNPJ ou CPF com pontuação; outro tamanho volta como veio. */
export const formatDoc = (doc, empty = '–') => {
  const n = String(doc ?? '').replace(/\D/g, '');
  if (n.length === 14) return n.replace(/(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})/, '$1.$2.$3/$4-$5');
  if (n.length === 11) return n.replace(/(\d{3})(\d{3})(\d{3})(\d{2})/, '$1.$2.$3-$4');
  return doc || empty;
};

export const plural = (n, one, many) => `${n.toLocaleString('pt-BR')} ${n === 1 ? one : many}`;
