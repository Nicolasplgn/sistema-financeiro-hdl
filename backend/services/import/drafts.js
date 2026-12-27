'use strict';

/**
 * Balancetes lidos e ainda não gravados. A leitura fica guardada no servidor:
 * dá para soltar vinte arquivos, conferir metade e terminar amanhã, sem enviar
 * de novo. Aqui também mora a memória de cada empresa: o lugar que alguém
 * escolheu para uma conta volta sozinho no mês seguinte.
 */

const crypto = require('crypto');
const { cnpjKey, cnpjRoot, isCnpj } = require('../../lib/cnpj');
const { OUT } = require('./balancete');

const fold = (v) => String(v ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toUpperCase().replace(/[^A-Z0-9]+/g, ' ').trim();
/**
 * Código e nome: trocar um dos dois na contabilidade faz a conta ser perguntada de
 * novo. Sem código (DRE), vale o grupo: há "Outros" em mais de um.
 */
const accountKey = (c) => {
    const code = String(c.codigo ?? '').replace(/[^0-9]/g, '');
    return crypto.createHash('sha1').update(`${code}|${fold(c.nome)}${code ? '' : `|${fold(c.grupo?.at(-1))}`}`).digest('hex');
};

/** Palavras que toda empresa tem no nome e não ajudam a reconhecer nenhuma. */
const COMMON = new Set(['LTDA', 'ME', 'EPP', 'SA', 'S', 'A', 'EIRELI', 'MEI', 'DE', 'DA', 'DO', 'DOS', 'DAS', 'E', 'COMERCIO', 'INDUSTRIA', 'SERVICOS', 'EMPRESA', 'CIA', 'COM', 'IND']);
const nameKey = (v) => fold(v).split(' ').filter((w) => !COMMON.has(w)).join(' ');

/**
 * De quem é o arquivo, entre as empresas que a pessoa pode lançar.
 * `sure` só quando o CNPJ é igual; pelo nome ou por outra filial, é um palpite para confirmar.
 */
function matchCompany(reading, fileName, companies) {
    const cnpj = cnpjKey(reading.cnpj);
    if (isCnpj(cnpj)) {
        const exact = companies.filter((c) => cnpjKey(c.tax_id) === cnpj);
        if (exact.length === 1) return { company: exact[0], sure: true, how: 'cnpj' };
        const root = companies.filter((c) => isCnpj(c.tax_id) && cnpjRoot(c.tax_id) === cnpjRoot(cnpj));
        if (root.length === 1 && exact.length === 0) return { company: root[0], sure: false, how: 'filial' };
        return { company: null, sure: false, how: exact.length > 1 ? 'repetido' : 'desconhecido' };
    }
    const where = ` ${nameKey(`${reading.topo ?? ''} ${fileName.replace(/\.[a-z]{3,4}$/i, '')}`)} `;
    const byName = companies.filter((c) => [c.name, c.trade_name].map(nameKey).some((n) => n.length >= 4 && where.includes(` ${n} `)));
    return byName.length === 1 ? { company: byName[0], sure: false, how: 'nome' } : { company: null, sure: false, how: 'sem-cnpj' };
}

/** As contas com o lugar que vale agora: o que a pessoa escolheu, o lembrado ou a sugestão da leitura. */
function effective(reading, choices) {
    return reading.contas.map((c) => {
        const choice = choices[c.id];
        return { ...c, linha: choice?.line ?? c.linha, sugestao: c.linha, origem: choice?.by ?? 'sugestao', conferir: !choice && (Boolean(c.conferir) || !c.linha) };
    });
}
/** Contas que pedem o olho de alguém: sem lugar, ou com lugar que o sistema não tem certeza. */
const countPending = (reading, choices) => effective(reading, choices).filter((c) => c.conferir).length;
const linesOf = (choices) => Object.fromEntries(Object.entries(choices).map(([id, c]) => [id, c.line]));

/** Troca o que veio da memória de outra empresa pelo da empresa certa. O que a pessoa escolheu fica. */
function applyMemory(reading, choices, memory) {
    const own = Object.fromEntries(Object.entries(choices).filter(([, c]) => c.by === 'pessoa'));
    for (const c of reading.contas) {
        const line = memory.get(accountKey(c));
        if (line && !own[c.id]) own[c.id] = { line, by: 'memoria' };
    }
    return own;
}

function createMemory(pool) {
    const load = async (companyId, conn = pool) => {
        if (!companyId) return new Map();
        const [rows] = await conn.query('SELECT account_key, line FROM account_memory WHERE company_id = ?', [companyId]);
        return new Map(rows.map((r) => [r.account_key, r.line]));
    };

    /** O que já se sabe: o gravado e o que a pessoa acabou de escolher nos outros arquivos abertos da empresa. */
    const known = (saved, drafts) => {
        const all = new Map(saved);
        for (const d of drafts) for (const c of d.reading.contas) if (d.choices[c.id]?.by === 'pessoa') all.set(accountKey(c), d.choices[c.id].line);
        return all;
    };

    /** Guarda só o que alguém escolheu. Sugestão do sistema não vira regra. */
    const learn = async (conn, companyId, reading, choices, userId) => {
        const rows = reading.contas.filter((c) => choices[c.id]?.by === 'pessoa')
            .map((c) => [companyId, accountKey(c), String(c.codigo).slice(0, 60), String(c.nome).slice(0, 255), choices[c.id].line, userId]);
        if (rows.length === 0) return 0;
        await conn.query(
            `INSERT INTO account_memory (company_id, account_key, code, name, line, updated_by) VALUES ?
             ON DUPLICATE KEY UPDATE line = VALUES(line), code = VALUES(code), name = VALUES(name), updated_by = VALUES(updated_by)`,
            [rows],
        );
        return rows.length;
    };
    return { load, known, learn };
}

module.exports = { matchCompany, effective, countPending, applyMemory, linesOf, createMemory, accountKey, OUT };
