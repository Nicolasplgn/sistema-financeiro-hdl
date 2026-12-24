'use strict';

/**
 * DRE em planilha (CSV ou Excel): mensal (12 colunas) ou anual consolidada
 * (coluna "31/12/AAAA"). Só lê o arquivo; quem grava é a rota.
 */

const XLSX = require('xlsx');

const parseDreValue = (val) => {
    if (val === null || val === undefined) return 0;
    if (typeof val === 'number') return isNaN(val) ? 0 : val;

    let str = val.toString().replace(/"/g, '').replace(/\u00a0/g, '').trim();
    if (str === '-' || str === '') return 0;

    // Se estiver entre parênteses, é negativo
    let isNegative = false;
    if (str.startsWith('(') && str.endsWith(')')) {
        isNegative = true;
        str = str.substring(1, str.length - 1);
    }

    const direct = parseFloat(str);
    if (!isNaN(direct) && !str.includes(',')) return isNegative ? -direct : direct;

    const cleaned = str.replace(/R\$\s*/gi, '').replace(/\./g, '').replace(',', '.').trim();
    const num = parseFloat(cleaned);
    
    return isNaN(num) ? 0 : (isNegative ? -num : num);
};

const parseDreCSVToMatrix = (buffer) => {
    const text = buffer.toString('utf8').replace(/^\uFEFF/, '');
    const lines = text.split(/\r?\n/).filter(l => l.trim() !== '');

    return lines.map(line => {
        const cols = [];
        let current = '';
        let inQuotes = false;
        for (let i = 0; i < line.length; i++) {
            const ch = line[i];
            if (ch === '"') { inQuotes = !inQuotes; }
            else if (ch === ';' && !inQuotes) { cols.push(current); current = ''; }
            else { current += ch; }
        }
        cols.push(current);
        return cols;
    });
};

// =================================================================================
// FUNÇÕES UTILITÁRIAS — IMPORTAÇÃO DE BALANCETE CSV (MOTOR 3.0 SUPER-BLINDADO)

const CATEGORIES = Object.freeze({
    revenue: { name: 'Receita Bruta (Importada)', type: 'REVENUE', column: 'revenue_product' },
    taxes: { name: 'Impostos e Deduções', type: 'EXPENSE', column: 'tax_icms' },
    purchases: { name: 'Custos Variáveis', type: 'EXPENSE', column: 'purchases_total' },
    expenses: { name: 'Despesas Operacionais', type: 'EXPENSE', column: 'expenses_total' },
});

/**
 * A primeira regra que reconhece o nome da conta decide o grupo. Siglas valem só
 * como palavra inteira: "Comissões" contém "iss", mas não é ISS.
 */
const RULES = [
    ['revenue', /receita|prestação de serviços|faturamento|serviços prestados/],
    ['taxes', /impostos|deduções|(?<!\p{L})(icms|pis|cofins|iss|issqn)(?!\p{L})|vendas canceladas/u],
    ['purchases', /custo|(?<!\p{L})(cmv|cpv|csv)(?!\p{L})|compra de insumos|locação de postes/u],
    ['expenses', /despesas|comiss|administrativas|ve[ií]culos|financeiras|tribut[aá]rias|água|energia|aluguel|honorários|serviços profissionais/],
];

const classify = (accountName) => RULES.find(([, rule]) => rule.test(accountName))?.[0] ?? null;

/** Procura a coluna "31/12/AAAA" no cabeçalho: DRE anual consolidada. */
const findAnnualColumn = (data) => {
    for (const row of data.slice(0, 10)) {
        if (!row || row.length < 4) continue;
        const col = row.findIndex((c) => typeof c === 'string' && c.includes('31/12'));
        if (col >= 0) return { col, year: row[col].match(/31\/12\/(\d{4})/)?.[1] ?? null };
    }
    return null;
};

/**
 * @returns {{ year: string, annual: boolean, ignored: string[], months: Array<{ period: string, columns: object, details: Array }> }}
 */
function parse(buffer, filename) {
    const ext = String(filename).split('.').pop().toLowerCase();
    let data;
    if (ext === 'csv') {
        data = parseDreCSVToMatrix(buffer);
    } else {
        const wb = XLSX.read(buffer, { type: 'buffer' });
        data = XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]], { header: 1 });
    }

    const annual = findAnnualColumn(data);
    const year = annual?.year ?? String(filename).match(/20\d{2}/)?.[0] ?? String(new Date().getFullYear());
    const months = new Map();
    const ignored = new Set();

    const add = (period, group, description, raw) => {
        const value = Math.abs(parseDreValue(raw));
        if (value === 0) return;
        if (!months.has(period)) months.set(period, { period, columns: {}, details: new Map() });
        const month = months.get(period);
        const cat = CATEGORIES[group];
        month.columns[cat.column] = (month.columns[cat.column] || 0) + value;
        const key = `${group}|${description.toUpperCase()}`;
        const detail = month.details.get(key) ?? { category: cat.name, type: cat.type, amount: 0, description };
        detail.amount += value;
        month.details.set(key, detail);
    };

    for (const row of data.slice(1)) {
        const cell = row?.[annual ? 3 : 0];
        // No arquivo anual, pula os totais (S) e a linha do cabeçalho.
        if (!cell || (annual && (row[0] === 'S' || String(row[annual.col]).includes('31/12')))) continue;
        const description = cell.toString();
        const group = classify(description.toLowerCase());
        if (!group) {
            // Linhas com valor que nenhuma regra reconheceu: a tela mostra para conferência.
            if (row.slice(annual ? 4 : 3, 15).some((v) => parseDreValue(v) !== 0)) ignored.add(description.trim());
            continue;
        }
        if (annual) {
            // O arquivo anual não separa os meses: o ano inteiro entra em dezembro.
            add(`${year}-12`, group, description, row[annual.col]);
        } else {
            for (let col = 3; col <= 14; col++) add(`${year}-${String(col - 2).padStart(2, '0')}`, group, description, row[col]);
        }
    }

    return {
        year,
        annual: Boolean(annual),
        ignored: [...ignored],
        months: [...months.values()].sort((a, b) => (a.period < b.period ? -1 : 1)).map((m) => ({ ...m, details: [...m.details.values()] })),
    };
}

module.exports = { parse, CATEGORIES };
