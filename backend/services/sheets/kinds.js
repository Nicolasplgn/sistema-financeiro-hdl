'use strict';

/**
 * O que dá para cadastrar por planilha. Cada tipo diz as abas, as colunas, como
 * ligar uma linha ao que já existe e como gravar. A leitura, a comparação e a
 * prévia são iguais para todos (engine.js).
 *
 * `titulo` com exemplo só inventado: o modelo vai para clientes.
 */

const pricing = require('../pricing/engine');
const { HttpError, num, text } = require('../../lib/http');
const { cnpjKey } = require('../../lib/cnpj');
const { todayKey } = require('../../lib/dates');
const { REGIMES, SYSTEMS, companyValues, assertNewCnpj, roomFor, createCompany } = require('../companies');
const { canManage, isAdmin, isStaff } = require('../security/access');
const { materialToItem } = require('../PricingService');
const { key, lookup } = require('./engine');

const options = (map) => Object.entries(map).map(([value, label]) => ({ value, label }));
const byName = (field) => (values, existing) => lookup(existing, field, (e) => key(e.values[field]), key(values[field]));
const byCnpj = (values, existing) => lookup(existing, 'cnpj', (e) => cnpjKey(e.values.tax_id), cnpjKey(values.tax_id));
const rowsOf = async (conn, sql, values) => (await conn.query(sql, values))[0];
const day = (v) => (v ? String(v).slice(0, 10) : undefined);
const blank = (v) => (v === null || v === '' ? undefined : v);
/** UPDATE só das colunas que mudaram, sempre preso à empresa. */
const update = (table, columns) => async ({ conn, company }, id, changes) => {
    const set = Object.fromEntries(Object.entries(changes).filter(([k]) => columns.includes(k)));
    if (Object.keys(set).length > 0) await conn.query(`UPDATE ${table} SET ? WHERE id = ? AND company_id = ?`, [set, id, company.id]);
};

// ------------------------------------------------------------------ empresas

const officeOf = (user) => (isStaff(user) ? user.office_id : null);

const empresas = {
    id: 'empresas', label: 'Empresas', scope: 'office', about: 'As empresas que você acompanha, com CNPJ, regime e sistema contábil.',
    tabs: [{
        id: 'empresas', name: 'Empresas',
        columns: [
            { key: 'name', title: 'Razão social', type: 'texto', max: 150, required: true, width: 38, example: 'Padaria Exemplo Ltda' },
            { key: 'trade_name', title: 'Nome fantasia', type: 'texto', max: 150, width: 26, example: 'Padaria Exemplo' },
            { key: 'tax_id', title: 'CNPJ', type: 'cnpj', width: 22, example: '11.222.333/0001-81', hint: 'É por ele que o sistema sabe de quem é cada balancete.' },
            { key: 'tax_regime', title: 'Regime', type: 'escolha', choices: options(REGIMES), required: true, width: 20, example: 'Simples Nacional' },
            { key: 'accounting_system', title: 'Sistema contábil', type: 'escolha', choices: SYSTEMS.map((s) => ({ value: s, label: s })), width: 20, example: 'Domínio', hint: 'De onde sai o balancete.' },
        ],
        load: async ({ companies, user }) => companies.filter((c) => canManage(user, c)).map((c) => ({
            id: c.id, row: c,
            values: { name: c.name, trade_name: blank(c.trade_name), tax_id: blank(c.tax_id), tax_regime: c.tax_regime ?? undefined, accounting_system: blank(c.accounting_system) },
        })),
        match: (values, existing) => (values.tax_id ? byCnpj(values, existing) : byName('name')(values, existing)),
        unique: (v) => (v.tax_id ? cnpjKey(v.tax_id) : key(v.name)),
        label: (v) => v.name,
        check: (ctx, { current, values }, state) => {
            if (current) return [];
            state.novas = (state.novas ?? 0) + 1;
            if (state.novas > state.room.free) return [state.room.message];
            // Sem CNPJ, o nome é a única pista; com CNPJ, pode ser outra unidade.
            return !values.tax_id ? [] : state.names.has(key(values.name)) && state.names.get(key(values.name)) === null ? ['Já existe uma empresa com este nome e sem CNPJ. Baixe a planilha preenchida e complete o CNPJ na linha dela.'] : [];
        },
        insert: async ({ conn, user }, v) => createCompany(conn, user, { ...await companyValues(user, v), owner_id: user.id, office_id: officeOf(user) }),
        update: async ({ conn, companies, user }, id, changes) => {
            const current = companies.find((c) => String(c.id) === String(id));
            const values = await companyValues(user, changes, current);
            await assertNewCnpj(conn, { ...current, ...values }, id);
            await conn.query('UPDATE companies SET ? WHERE id = ?', [values, id]);
        },
    }],
    prepare: async ({ conn, user, companies }) => ({
        room: await roomFor(conn, user, officeOf(user)),
        names: new Map(companies.map((c) => [key(c.name), c.tax_id || null])),
    }),
};

// ------------------------------------------------------------------ clientes e fornecedores

const parceiros = {
    id: 'parceiros', label: 'Clientes e fornecedores', scope: 'company', about: 'Quem compra de você e quem vende para você.',
    tabs: [{
        id: 'parceiros', name: 'Clientes e fornecedores',
        columns: [
            { key: 'name', title: 'Nome', type: 'texto', max: 150, required: true, width: 38, example: 'Mercado Modelo' },
            { key: 'type', title: 'Tipo', type: 'escolha', choices: options({ CLIENT: 'Cliente', SUPPLIER: 'Fornecedor', BOTH: 'Os dois' }), required: true, width: 16, example: 'Cliente' },
            { key: 'tax_id', title: 'CNPJ ou CPF', type: 'cnpj', cpf: true, width: 22, example: '11.222.333/0001-81' },
            { key: 'phone', title: 'Telefone', type: 'texto', max: 20, width: 18, example: '(11) 4000-0000' },
            { key: 'email', title: 'E-mail', type: 'texto', max: 100, width: 30, example: 'compras@exemplo.com.br' },
        ],
        load: async ({ conn, company }) => (await rowsOf(conn, 'SELECT * FROM partners WHERE company_id = ? ORDER BY name', [company.id]))
            .map((p) => ({ id: p.id, values: { name: p.name, type: p.type, tax_id: blank(p.tax_id), phone: blank(p.phone), email: blank(p.email) } })),
        match: (values, existing) => {
            const same = values.tax_id ? byCnpj(values, existing) : [];
            // Mesmo nome com outro CNPJ é outra unidade; sem CNPJ no sistema, é o mesmo cadastro para completar.
            return same.length > 0 ? same : byName('name')(values, existing).filter((e) => !values.tax_id || !e.values.tax_id);
        },
        unique: (v) => `${key(v.name)}|${cnpjKey(v.tax_id)}`,
        label: (v) => v.name,
        insert: async ({ conn, company }, v) => (await conn.query('INSERT INTO partners SET ?', [{ company_id: company.id, name: v.name, type: v.type, tax_id: v.tax_id ?? null, phone: v.phone ?? null, email: v.email ?? null }]))[0].insertId,
        update: update('partners', ['name', 'type', 'tax_id', 'phone', 'email']),
    }],
};

// ------------------------------------------------------------------ custos, folha e pró-labore

const money = (keyName, title, extra = {}) => ({ key: keyName, title, type: 'valor', width: 16, ...extra });
const PAYROLL = ['base_salary', 'overtime', 'bonus', 'commission', 'transport_voucher', 'meal_voucher'];

const custos = {
    id: 'custos', label: 'Custos, folha e pró-labore', scope: 'company', extra: 'precos', about: 'O que a empresa paga todo mês, para entrar no preço.',
    prepare: async ({ conn, company }) => ({ settings: pricing.mergeSettings((await rowsOf(conn, 'SELECT * FROM pricing_settings WHERE company_id = ?', [company.id]))[0] ?? {}) }),
    tabs: [{
        id: 'fixos', name: 'Custos fixos',
        columns: [
            { key: 'name', title: 'Descrição', type: 'texto', max: 150, required: true, width: 40, example: 'Aluguel do galpão' },
            money('amount', 'Valor por mês', { required: true, example: 4500 }),
        ],
        load: async ({ conn, company }) => (await rowsOf(conn, 'SELECT id, name, amount FROM fixed_expenses WHERE company_id = ? ORDER BY name', [company.id])).map((r) => ({ id: r.id, values: { name: r.name, amount: num(r.amount) } })),
        match: byName('name'), unique: (v) => key(v.name), label: (v) => v.name,
        insert: async ({ conn, company }, v) => (await conn.query("INSERT INTO fixed_expenses SET ?, category = 'GERAL'", [{ company_id: company.id, name: v.name, amount: v.amount }]))[0].insertId,
        update: update('fixed_expenses', ['name', 'amount']),
    }, {
        id: 'folha', name: 'Folha',
        columns: [
            { key: 'employee_name', title: 'Nome', type: 'texto', max: 150, required: true, width: 32, example: 'Pessoa Exemplo' },
            { key: 'role', title: 'Cargo', type: 'texto', max: 100, width: 22, example: 'Atendente' },
            { key: 'cost_center', title: 'Setor', type: 'texto', max: 100, width: 18, example: 'Loja' },
            { key: 'admission_date', title: 'Admissão', type: 'data', width: 14, example: '05/01/2026' },
            money('base_salary', 'Salário', { example: 2000, hint: 'Com o salário, o sistema calcula férias, 13º, FGTS e multa.' }),
            money('overtime', 'Horas extras'), money('bonus', 'Gratificação'), money('commission', 'Comissão'),
            money('transport_voucher', 'Vale-transporte', { example: 200 }), money('meal_voucher', 'Vale-refeição', { example: 400 }),
            money('total_cost', 'Custo total', { hint: 'Só para quem você não quer detalhar: preencha este e deixe o salário vazio.' }),
        ],
        load: async ({ conn, company }) => (await rowsOf(conn, 'SELECT * FROM payroll_expenses WHERE company_id = ? ORDER BY employee_name', [company.id])).map((r) => {
            const detailed = r.base_salary !== null;
            return {
                id: r.id,
                values: {
                    employee_name: r.employee_name, role: blank(r.role), cost_center: blank(r.cost_center), admission_date: day(r.admission_date),
                    ...Object.fromEntries(PAYROLL.map((f) => [f, detailed ? num(r[f]) : undefined])), total_cost: detailed ? undefined : num(r.total_cost),
                },
            };
        }),
        match: byName('employee_name'), unique: (v) => key(v.employee_name), label: (v) => v.employee_name,
        check: (ctx, { values, given }) => {
            if (given.base_salary !== undefined && given.total_cost !== undefined) return ['Preencha o Salário ou o Custo total, não os dois.'];
            if (values.base_salary === undefined && values.total_cost === undefined) return ['Falta preencher o Salário ou o Custo total.'];
            if (values.base_salary === undefined && PAYROLL.some((f) => num(given[f]) > 0)) return ['Para usar horas extras, vales ou comissão, preencha o Salário.'];
            return [];
        },
        insert: async ({ conn, company }, v, state) => (await conn.query('INSERT INTO payroll_expenses SET ?', [{ company_id: company.id, ...payrollRow(v, {}, state.settings) }]))[0].insertId,
        update: async ({ conn, company }, id, changes, values, state) => conn.query('UPDATE payroll_expenses SET ? WHERE id = ? AND company_id = ?', [payrollRow(values, changes, state.settings), id, company.id]),
    }, {
        id: 'prolabore', name: 'Pró-labore',
        columns: [
            { key: 'partner_name', title: 'Sócio', type: 'texto', max: 150, required: true, width: 32, example: 'Sócio Exemplo' },
            money('total_cost', 'Valor por mês', { required: true, example: 5000 }),
        ],
        load: async ({ conn, company }) => (await rowsOf(conn, 'SELECT id, partner_name, total_cost FROM prolabore_expenses WHERE company_id = ? ORDER BY partner_name', [company.id])).map((r) => ({ id: r.id, values: { partner_name: r.partner_name, total_cost: num(r.total_cost) } })),
        match: byName('partner_name'), unique: (v) => key(v.partner_name), label: (v) => v.partner_name,
        insert: async ({ conn, company }, v) => (await conn.query('INSERT INTO prolabore_expenses SET ?', [{ company_id: company.id, partner_name: v.partner_name, total_cost: v.total_cost }]))[0].insertId,
        update: update('prolabore_expenses', ['partner_name', 'total_cost']),
    }],
};

/** Com salário, o custo sai do cálculo da folha; só com o custo total, vale o que foi escrito. */
function payrollRow(v, changes, settings) {
    const total = changes.total_cost !== undefined || v.base_salary === undefined;
    const parts = Object.fromEntries(PAYROLL.map((f) => [f, total ? (f === 'base_salary' ? null : 0) : num(v[f])]));
    return {
        employee_name: v.employee_name, role: v.role ?? null, cost_center: v.cost_center ?? null, admission_date: v.admission_date ?? null, ...parts,
        total_cost: total ? num(v.total_cost) : pricing.calcFolhaFuncionario(parts, settings).custo,
    };
}

// ------------------------------------------------------------------ materiais e fichas técnicas

/** Nomes que levam a cada cadastro, inclusive aos que esta mesma planilha cria (`ref.id` chega quando a linha é gravada). */
const nameIndex = () => {
    const names = new Map();
    const ids = new Map();
    const lines = new Map();
    const point = (ref, name) => { if (names.has(name)) names.get(name).add(ref); else names.set(name, new Set([ref])); };
    return {
        add: (id, list) => { const ref = { id }; ids.set(String(id), ref); list.forEach((n) => point(ref, n)); },
        addLine: (line, list) => { const ref = {}; lines.set(line, ref); list.forEach((n) => point(ref, n)); },
        also: (id, name) => { const ref = ids.get(String(id)); if (ref) point(ref, name); },
        saved: (line, id) => { lines.get(line).id = id; },
        find: (name) => [...(names.get(name) ?? [])],
    };
};
const refer = (index, value, what) => {
    const found = index.find(key(value));
    if (found.length === 0) return { error: `${what} "${text(value, 60)}" não está no sistema nem na aba dele.` };
    if (found.length > 1) return { error: `Há mais de um ${what.toLowerCase()} chamado "${text(value, 60)}". Dê nomes diferentes antes.` };
    return { ref: found[0] };
};

const fichas = {
    id: 'fichas', label: 'Materiais e fichas técnicas', scope: 'company', extra: 'precos', about: 'Os materiais com preço, os produtos e quanto vai de cada material em um produto.',
    prepare: async () => ({ materials: nameIndex(), products: nameIndex() }),
    tabs: [{
        id: 'materiais', name: 'Materiais',
        columns: [
            { key: 'name', title: 'Material', type: 'texto', max: 255, required: true, width: 40, example: 'Farinha de trigo' },
            { key: 'price', title: 'Preço sem IPI', type: 'valor', decimals: 4, required: true, width: 16, example: 4.5 },
            { key: 'is_national', title: 'Origem', type: 'escolha', choices: [{ value: 1, label: 'Nacional' }, { value: 0, label: 'Importado' }], required: true, width: 14, example: 'Nacional' },
            { key: 'ipi_percent', title: 'IPI (%)', type: 'percentual', width: 10, example: 5, hint: 'Escreva 5 para 5%.' },
            { key: 'ncm', title: 'NCM', type: 'texto', max: 20, width: 14, example: '1101.00.10' },
        ],
        load: async ({ conn, company }, state) => {
            const list = (await rowsOf(conn, 'SELECT * FROM materials WHERE company_id = ? ORDER BY name, id', [company.id])).map((m) => {
                const item = materialToItem(m);
                return { id: m.id, values: { name: m.name, price: item.imported + item.national, is_national: item.imported > 0 ? 0 : item.national > 0 ? 1 : Number(m.is_national) ? 1 : 0, ipi_percent: num(m.ipi_percent), ncm: blank(m.ncm) } };
            });
            state.materials = nameIndex();
            for (const m of list) state.materials.add(m.id, [key(m.values.name)]);
            return list;
        },
        match: byName('name'), unique: (v) => key(v.name), label: (v) => v.name,
        accept: (line, state) => {
            if (line.situacao === 'novo') state.materials.addLine(line, [key(line.values.name)]);
            else state.materials.also(line.id, key(line.values.name));
        },
        saved: (line, id, state) => state.materials.saved(line, id),
        insert: async ({ conn, company }, v) => (await conn.query('INSERT INTO materials SET ?', [{ company_id: company.id, ...materialRow(v) }]))[0].insertId,
        update: async ({ conn, company }, id, changes, values) => conn.query('UPDATE materials SET ? WHERE id = ? AND company_id = ?', [materialRow(values), id, company.id]),
    }, {
        id: 'produtos', name: 'Produtos',
        columns: [
            { key: 'name', title: 'Produto', type: 'texto', max: 255, required: true, width: 40, example: 'Pão francês' },
            { key: 'sku', title: 'Modelo', type: 'texto', max: 100, width: 18, example: 'PF-01' },
        ],
        load: async ({ conn, company }, state) => {
            const list = (await rowsOf(conn, 'SELECT id, name, sku FROM products WHERE company_id = ? ORDER BY sort_order, id', [company.id])).map((p) => ({ id: p.id, values: { name: p.name, sku: blank(p.sku) } }));
            state.products = nameIndex();
            for (const p of list) state.products.add(p.id, productNames(p.values));
            return list;
        },
        match: (values, existing) => {
            const same = values.sku ? byName('sku')(values, existing) : [];
            return same.length > 0 ? same : byName('name')(values, existing).filter((e) => !values.sku || !e.values.sku);
        },
        unique: (v) => `${key(v.name)}|${key(v.sku)}`, label: (v) => v.sku || v.name,
        accept: (line, state) => { if (line.situacao === 'novo') state.products.addLine(line, productNames(line.values)); },
        saved: (line, id, state) => state.products.saved(line, id),
        insert: async ({ conn, company }, v) => {
            const [[{ next }]] = await conn.query('SELECT COALESCE(MAX(sort_order), 0) + 1 AS next FROM products WHERE company_id = ?', [company.id]);
            return (await conn.query('INSERT INTO products SET ?', [{ company_id: company.id, name: v.name, sku: v.sku ?? null, sort_order: next, allocation_percent: 0 }]))[0].insertId;
        },
        update: update('products', ['name', 'sku']),
    }, {
        id: 'ficha', name: 'Ficha técnica',
        columns: [
            { key: 'product', title: 'Produto', type: 'texto', refers: true, max: 255, required: true, width: 40, example: 'Pão francês', hint: 'O nome ou o modelo, como na aba Produtos.' },
            { key: 'material', title: 'Material', type: 'texto', refers: true, max: 255, required: true, width: 40, example: 'Farinha de trigo', hint: 'Como na aba Materiais.' },
            { key: 'quantity', title: 'Quantidade', type: 'quantidade', decimals: 4, required: true, width: 14, example: 0.05 },
        ],
        load: async ({ conn, company }) => (await rowsOf(conn, `SELECT pb.id, pb.quantity, pb.product_id, pb.material_id, COALESCE(NULLIF(p.sku, ''), p.name) AS product, m.name AS material
             FROM product_boms pb JOIN products p ON p.id = pb.product_id JOIN materials m ON m.id = pb.material_id WHERE p.company_id = ? AND m.company_id = ? ORDER BY p.sort_order, p.id, pb.id`, [company.id, company.id]))
            .map((r) => ({ id: r.id, product_id: r.product_id, material_id: r.material_id, values: { product: r.product, material: r.material, quantity: num(r.quantity) } })),
        match: (values, existing, state) => {
            const p = refer(state.products, values.product, 'Produto').ref?.id;
            const m = refer(state.materials, values.material, 'Material').ref?.id;
            return p && m ? lookup(existing, 'par', (e) => `${e.product_id}|${e.material_id}`, `${p}|${m}`) : [];
        },
        unique: (v) => `${key(v.product)}|${key(v.material)}`,
        label: (v) => `${v.product}: ${v.material}`,
        check: (ctx, { values, given, current }, state) => {
            if (num(values.quantity) <= 0) return ['A Quantidade precisa ser maior que zero. Para tirar o material, use a ficha técnica na tela.'];
            // Linha com código só muda a quantidade: trocar o material é outra linha.
            if (current) return ['product', 'material'].some((f) => given[f] !== undefined && key(given[f]) !== key(current.values[f]) && !sameRef(state, f, given[f], current)) ? ['Para trocar o produto ou o material, crie uma linha nova, sem código.'] : [];
            return [refer(state.products, values.product, 'Produto').error, refer(state.materials, values.material, 'Material').error].filter(Boolean);
        },
        insert: async ({ conn }, v, state) => (await conn.query('INSERT INTO product_boms SET ?', [{ product_id: refer(state.products, v.product, 'Produto').ref.id, material_id: refer(state.materials, v.material, 'Material').ref.id, quantity: v.quantity }]))[0].insertId,
        update: async ({ conn }, id, changes) => { if (changes.quantity !== undefined) await conn.query('UPDATE product_boms SET quantity = ? WHERE id = ?', [changes.quantity, id]); },
    }],
};

const productNames = (v) => [...new Set([key(v.name), key(v.sku)].filter(Boolean))];
const sameRef = (state, field, value, current) => {
    const list = field === 'product' ? state.products : state.materials;
    return String(refer(list, value, '').ref?.id) === String(field === 'product' ? current.product_id : current.material_id);
};
/** Um preço só, na coluna da origem: é assim que a ficha técnica lê. */
const materialRow = (v) => ({ name: v.name, ncm: v.ncm ?? '', ipi_percent: num(v.ipi_percent), is_national: Number(v.is_national), price_national: Number(v.is_national) ? v.price : 0, price_imported: Number(v.is_national) ? 0 : v.price });

// ------------------------------------------------------------------ contas a pagar e a receber

/** Mesma conta: tipo, vencimento, valor e descrição iguais. */
const sameBill = (v) => [v.type, v.due_date, num(v.amount).toFixed(2), key(v.description)].join('|');

const contas = {
    id: 'contas', label: 'Contas a pagar e a receber', scope: 'company', extra: 'caixa', about: 'Uma linha por conta. As que se repetem todo mês ficam mais fáceis na tela do Caixa.',
    // Conta já lançada e igual é ignorada: enviar a mesma planilha duas vezes não duplica nada.
    onlyNew: true,
    choices: async ({ conn, company }) => {
        const [categories, banks] = await Promise.all([
            rowsOf(conn, "SELECT id, name, type FROM categories WHERE dre_line IS NOT NULL AND name NOT LIKE '%(Balancete)' ORDER BY type DESC, name"),
            rowsOf(conn, 'SELECT id, name FROM bank_accounts WHERE company_id = ? AND is_active = 1 ORDER BY name', [company.id]),
        ]);
        return { category_id: categories.map((c) => ({ value: c.id, label: c.name, type: c.type })), bank_account_id: banks.map((b) => ({ value: b.id, label: b.name })) };
    },
    prepare: async ({ conn, company }) => ({
        categories: new Map((await rowsOf(conn, 'SELECT id, name, type FROM categories')).map((c) => [String(c.id), c])),
        banks: await rowsOf(conn, 'SELECT id FROM bank_accounts WHERE company_id = ? AND is_active = 1', [company.id]),
    }),
    tabs: [{
        id: 'contas', name: 'Contas',
        columns: [
            { key: 'type', title: 'Tipo', type: 'escolha', choices: [{ value: 'EXPENSE', label: 'A pagar' }, { value: 'REVENUE', label: 'A receber' }], required: true, width: 14, example: 'A pagar' },
            { key: 'description', title: 'Descrição', type: 'texto', max: 160, required: true, width: 36, example: 'Aluguel de janeiro' },
            { key: 'amount', title: 'Valor', type: 'valor', required: true, width: 14, example: 4500 },
            { key: 'due_date', title: 'Vencimento', type: 'data', required: true, width: 14, example: '05/01/2026' },
            { key: 'category_id', title: 'Categoria', type: 'escolha', required: true, width: 28, example: 'Aluguel', hint: 'Diz onde a conta entra na DRE.' },
            { key: 'partner', title: 'Cliente ou fornecedor', type: 'texto', max: 150, width: 30, example: 'Imobiliária Exemplo', hint: 'Se for nome novo, o sistema cadastra.' },
            { key: 'competence', title: 'Mês da DRE', type: 'data', width: 14, example: '01/12/2025', hint: 'Só se for diferente do vencimento. Escreva qualquer dia do mês.' },
            { key: 'paid_date', title: 'Pago em', type: 'data', width: 14, hint: 'Deixe vazio se ainda está em aberto.' },
            { key: 'bank_account_id', title: 'Banco', type: 'escolha', width: 20, hint: 'Obrigatório só para conta paga, se houver mais de um banco.' },
        ],
        load: async ({ conn, company }) => (await rowsOf(conn, "SELECT b.id, b.type, b.description, b.amount, b.due_date FROM bills b WHERE b.company_id = ?", [company.id]))
            .map((b) => ({ id: b.id, values: { type: b.type, description: b.description, amount: num(b.amount), due_date: day(b.due_date) } })),
        match: (v, existing) => lookup(existing, 'conta', (e) => sameBill(e.values), sameBill(v)).slice(0, 1),
        unique: (v) => sameBill(v),
        label: (v) => v.description,
        check: (ctx, { values: v, current }, state) => {
            if (current) return [];
            const errors = [];
            if (!(num(v.amount) > 0)) errors.push('O Valor precisa ser maior que zero.');
            const category = state.categories.get(String(v.category_id));
            if (category && category.type !== v.type) errors.push(`"${category.name}" é uma categoria de ${category.type === 'REVENUE' ? 'entrada' : 'saída'}.`);
            if (v.paid_date && v.paid_date > todayKey()) errors.push('O dia em "Pago em" ainda não chegou.');
            if (v.paid_date && !v.bank_account_id && state.banks.length !== 1) errors.push(state.banks.length === 0 ? 'Para conta paga, cadastre antes um banco no Caixa.' : 'Diga de qual Banco saiu ou entrou.');
            return errors;
        },
        insert: async ({ conn, company, user }, v, state) => {
            let partner = null;
            if (v.partner) {
                const [found] = await rowsOf(conn, 'SELECT id FROM partners WHERE company_id = ? AND name = ? ORDER BY id LIMIT 1', [company.id, v.partner]);
                partner = found?.id ?? (await conn.query('INSERT INTO partners (company_id, name, type) VALUES (?, ?, ?)', [company.id, v.partner, v.type === 'REVENUE' ? 'CLIENT' : 'SUPPLIER']))[0].insertId;
            }
            return (await conn.query('INSERT INTO bills SET ?', [{
                company_id: company.id, type: v.type, description: v.description, category_id: v.category_id, partner_id: partner, amount: v.amount, due_date: v.due_date,
                competence: `${(v.competence ?? v.due_date).slice(0, 7)}-01`, paid_date: v.paid_date ?? null, paid_amount: v.paid_date ? v.amount : null,
                bank_account_id: v.bank_account_id ?? (v.paid_date ? state.banks[0].id : null), created_by: user.id,
            }]))[0].insertId;
        },
        update: async () => { throw new HttpError(500, 'Conta já lançada não muda pela planilha.'); },
    }],
    after: ({ conn, company }) => conn.query('UPDATE companies SET bills_from = ? WHERE id = ? AND bills_from IS NULL', [`${todayKey().slice(0, 7)}-01`, company.id]),
};

const KINDS = Object.freeze({ empresas, parceiros, custos, fichas, contas });
const canUse = (kind, user) => kind.scope !== 'office' || isAdmin(user) || isStaff(user) || user.role === 'ADMIN';

module.exports = { KINDS, canUse };
