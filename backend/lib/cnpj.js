'use strict';

/** CNPJ sem pontuação. Desde 2026 ele pode ter letras: nada aqui joga letra fora. */
const cnpjKey = (v) => String(v ?? '').toUpperCase().replace(/[^0-9A-Z]/g, '');
const isCnpj = (v) => /^[0-9A-Z]{12}\d{2}$/.test(cnpjKey(v));
/** Os 8 primeiros são da empresa; o resto diz se é matriz ou filial. */
const cnpjRoot = (v) => cnpjKey(v).slice(0, 8);

const IN_TEXT = /(?<![0-9A-Z])[0-9A-Z]{2}\.?[0-9A-Z]{3}\.?[0-9A-Z]{3}\/[0-9A-Z]{4}-?\d{2}(?!\d)/i;
/** O primeiro CNPJ escrito num texto, ou null. */
const findCnpj = (s) => String(s ?? '').match(IN_TEXT)?.[0] ?? null;

module.exports = { cnpjKey, isCnpj, cnpjRoot, findCnpj };
