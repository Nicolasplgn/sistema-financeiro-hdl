'use strict';

/** Lançamentos mensais: ler, gravar, copiar, excluir e importar. */

const express = require('express');
const { HttpError, route, num, text, idOrNull, monthKey } = require('../lib/http');
const { entryTotals } = require('../services/finance/totals');
const { createMonths } = require('../services/finance/months');
const { todayKey } = require('../lib/dates');
const { monthStatus } = require('../services/finance/overview');
const { fixMojibake } = require('../services/dre/engine');
const { lineOf } = require('../services/finance/lines');
const balancete = require('../services/import/balancete');
const dreSpreadsheet = require('../services/import/dreSpreadsheet');
const { readFile } = require('../services/import/reader');

/** Colunas de valor do mês. Tudo que grava um lançamento passa por esta lista. */
const VALUE_COLUMNS = Object.freeze([
    'revenue_product', 'revenue_resale', 'revenue_service', 'revenue_rent', 'revenue_other',
    'tax_icms', 'tax_difal', 'tax_iss', 'tax_pis', 'tax_cofins', 'tax_csll', 'tax_irpj', 'tax_additional_irpj', 'tax_fust', 'tax_funtell',
    'purchases_total', 'expenses_total', 'patrimonial_movements',
]);

/**
 * Uma categoria por linha do resultado para as contas do balancete. Já nascem com
 * a linha: a DRE usa o que a pessoa conferiu, sem adivinhar de novo pelo nome.
 */
const BALANCETE_CATEGORIES = Object.freeze({
    rec_produtos: 'Venda de produção própria (Balancete)', rec_mercadorias: 'Venda de mercadorias (Balancete)', rec_servicos: 'Venda de serviços (Balancete)',
    rec_alugueis: 'Aluguéis recebidos (Balancete)', rec_financeiras: 'Receitas financeiras (Balancete)', outras_receitas: 'Receitas fora da venda (Balancete)',
    custo_vendas: 'Custo do que é vendido (Balancete)', desp_pessoal: 'Despesas com pessoal (Balancete)', desp_comerciais: 'Despesas comerciais (Balancete)',
    desp_administrativas: 'Despesas administrativas (Balancete)', desp_tributarias: 'Taxas e alvarás (Balancete)', desp_financeiras: 'Despesas financeiras (Balancete)',
    ded_icms: 'ICMS ou DAS sobre a venda (Balancete)', ded_difal: 'DIFAL sobre a venda (Balancete)', ded_pis: 'PIS sobre a venda (Balancete)', ded_cofins: 'COFINS sobre a venda (Balancete)',
    ded_iss: 'ISS sobre a venda (Balancete)', ded_telecom: 'FUST e FUNTTEL (Balancete)', irpj: 'IRPJ sobre o lucro (Balancete)', csll: 'CSLL sobre o lucro (Balancete)',
});

const digits = (v) => String(v ?? '').replace(/\D/g, '');
const lastDay = (month) => `${month}-${String(new Date(Number(month.slice(0, 4)), Number(month.slice(5, 7)), 0).getDate()).padStart(2, '0')}`;
const monthLabel = (month) => month.split('-').reverse().join('/');

module.exports = function createEntriesRouter({ pool, access, upload, logAction }) {
    const router = express.Router();
    const months = createMonths(pool);

    const inTransaction = async (work) => {
        const conn = await pool.getConnection();
        try {
            await conn.beginTransaction();
            const result = await work(conn);
            await conn.commit();
            return result;
        } catch (error) {
            await conn.rollback();
            throw error;
        } finally {
            conn.release();
        }
    };

    const findEntry = async (companyId, month, conn = pool) => {
        const [rows] = await conn.execute('SELECT * FROM monthly_entries WHERE company_id = ? AND period_start = ?', [companyId, `${month}-01`]);
        return rows[0] ?? null;
    };

    /** Grava as colunas de um mês (cria ou atualiza) e devolve o id. */
    const saveEntry = async (conn, companyId, month, columns, notes) => {
        const existing = await findEntry(companyId, month, conn);
        const names = Object.keys(columns);
        if (existing) {
            await conn.query(`UPDATE monthly_entries SET ${[...names, 'notes'].map((c) => `${c} = ?`).join(', ')} WHERE id = ?`, [...names.map((c) => columns[c]), notes, existing.id]);
            return existing.id;
        }
        const [r] = await conn.query(
            `INSERT INTO monthly_entries (company_id, period_start, period_end, notes${names.map((c) => `, ${c}`).join('')}) VALUES (?, ?, ?, ?${names.map(() => ', ?').join('')})`,
            [companyId, `${month}-01`, lastDay(month), notes, ...names.map((c) => columns[c])],
        );
        return r.insertId;
    };

    /** O número do parceiro vem da tela: sem conferir, daria para apontar para o de outra empresa e ler o nome dele no ranking. */
    const assertPartners = async (conn, companyId, details) => {
        const ids = [...new Set(details.map((d) => idOrNull(d.partner_id)).filter(Boolean))];
        if (ids.length === 0) return;
        const [own] = await conn.query('SELECT id FROM partners WHERE company_id = ? AND id IN (?)', [companyId, ids]);
        if (own.length !== ids.length) throw new HttpError(400, 'Uma das contas aponta para um cliente ou fornecedor que não é desta empresa.');
    };

    const replaceDetails = async (conn, companyId, entryId, details) => {
        await assertPartners(conn, companyId, details);
        await conn.execute('DELETE FROM entry_details WHERE entry_id = ?', [entryId]);
        if (details.length === 0) return;
        await conn.query('INSERT INTO entry_details (entry_id, partner_id, category_id, type, amount, description) VALUES ?', [
            details.map((d) => [entryId, idOrNull(d.partner_id), idOrNull(d.category_id), d.type === 'REVENUE' ? 'REVENUE' : 'EXPENSE', num(d.amount), text(d.description, 255)]),
        ]);
    };

    /** Todas as colunas; as que não vieram entram como zero. */
    const fullColumns = (values) => Object.fromEntries(VALUE_COLUMNS.map((c) => [c, num(values[c])]));

    /** Dos meses pedidos, os que hoje são a soma das contas do Caixa. */
    const fromBills = async (companyId, list) => {
        const derived = new Set((await months.entries([companyId])).filter((e) => e.origem === 'contas').map((e) => String(e.period_start).slice(0, 7)));
        return list.filter((m) => derived.has(m));
    };

    const coded = (message) => Object.assign(new HttpError(409, message), { code: 'MES_PREENCHIDO' });

    /** Importar por cima de um mês com valores exige um "sim" explícito. */
    const assertCanOverwrite = async (companyId, list, confirmed) => {
        if (confirmed) return;
        const filled = [];
        for (const m of list) if (await findEntry(companyId, m)) filled.push(monthLabel(m));
        const summed = (await fromBills(companyId, list)).map(monthLabel);
        const warnings = [
            filled.length > 0 && `${filled.join(', ')} já ${filled.length === 1 ? 'tem valores lançados, que serão trocados' : 'têm valores lançados, que serão trocados'} pelos do arquivo.`,
            summed.length > 0 && `${summed.join(', ')} hoje ${summed.length === 1 ? 'é a soma' : 'são a soma'} das contas do Caixa e ${summed.length === 1 ? 'passa' : 'passam'} a usar os totais do arquivo. As contas continuam no Caixa.`,
        ].filter(Boolean);
        if (warnings.length > 0) throw coded(warnings.join(' '));
    };

    const isConfirmed = (v) => v === true || v === 'true' || v === '1';

    // ------------------------------------------------------------------ leitura

    /** Os 12 meses do ano: situação, totais e quantas contas detalhadas cada um tem. */
    router.get('/months', route(async (req, res) => {
        const company = await access.assertCompany(req.user, req.query.companyId);
        const year = Number(req.query.year) || new Date().getFullYear();
        const all = await months.entries([company.id]);
        const rows = all.filter((e) => String(e.period_start).slice(0, 4) === String(year));
        const typedIds = rows.filter((e) => e.origem === 'totais').map((e) => e.id);
        const [counts] = typedIds.length > 0 ? await pool.query('SELECT entry_id, COUNT(*) AS contas FROM entry_details WHERE entry_id IN (?) GROUP BY entry_id', [typedIds]) : [[]];
        const contas = new Map(counts.map((c) => [String(c.entry_id), Number(c.contas)]));
        const byKey = new Map(rows.map((r) => [String(r.period_start).slice(0, 7), r]));
        const { primeiro, anos } = months.span(all);
        const meses = monthStatus({ year, launched: new Set(byKey.keys()), firstMonth: primeiro, today: todayKey() })
            .map((m) => {
                const e = byKey.get(m.mes);
                if (!e) return m;
                const common = { ...m, origem: e.origem, parcial: e.parcial, ...entryTotals(e) };
                return e.origem === 'contas'
                    ? { ...common, entry_id: null, contas: e.qtd_contas, observacao: '' }
                    : { ...common, entry_id: e.id, contas: contas.get(String(e.id)) ?? 0, observacao: e.notes || '' };
            });
        res.json({ ano: year, anos, meses });
    }));

    router.get('/entries', route(async (req, res) => {
        const company = await access.assertCompany(req.user, req.query.companyId);
        const entry = await findEntry(company.id, monthKey(req.query.month));
        if (!entry) { res.json(null); return; }
        const [details] = await pool.execute(
            `SELECT ed.*, c.name AS category_name FROM entry_details ed LEFT JOIN categories c ON c.id = ed.category_id WHERE ed.entry_id = ? ORDER BY ed.id`,
            [entry.id],
        );
        // Importações antigas gravaram acento quebrado; a tela mostra certo e, ao salvar o mês, corrige.
        res.json({ ...entry, details: details.map((d) => ({ ...d, description: fixMojibake(d.description) })) });
    }));

    // ------------------------------------------------------------------ gravação

    /**
     * Corpo: { companyId, month, values: { coluna: valor }, notes, details?, confirm? }. Sem `details`, o detalhamento
     * fica como está. `confirm` é preciso quando o mês é a soma das contas: digitar o total troca a origem dele.
     */
    router.put('/entries', route(async (req, res) => {
        const company = await access.assertCompany(req.user, req.body.companyId);
        const month = monthKey(req.body.month);
        const values = req.body.values;
        if (!values || typeof values !== 'object') throw new HttpError(400, 'Faltam os valores do mês.');
        const columns = Object.fromEntries(VALUE_COLUMNS.filter((c) => values[c] !== undefined).map((c) => [c, num(values[c])]));
        if (!isConfirmed(req.body.confirm) && (await fromBills(company.id, [month])).length > 0) throw coded(`${monthLabel(month)} é a soma das contas do Caixa. Confirme para usar os totais digitados no lugar.`);
        const id = await inTransaction(async (conn) => {
            const isNew = !await findEntry(company.id, month, conn);
            const entryId = await saveEntry(conn, company.id, month, isNew ? fullColumns(columns) : columns, text(req.body.notes, 5000));
            if (Array.isArray(req.body.details)) await replaceDetails(conn, company.id, entryId, req.body.details);
            return entryId;
        });
        await logAction(req.user, 'MES_SALVO', `Lançamento de ${monthLabel(month)} salvo em ${company.name}.`);
        res.json({ success: true, id });
    }));

    router.post('/entries/clone', route(async (req, res) => {
        const company = await access.assertCompany(req.user, req.body.companyId);
        const from = monthKey(req.body.sourceMonth, 'mês de origem');
        const to = monthKey(req.body.targetMonth, 'mês de destino');
        const source = await findEntry(company.id, from);
        if (!source) throw new HttpError(404, `${monthLabel(from)} não tem lançamento para copiar.`);
        if (await findEntry(company.id, to)) throw new HttpError(409, `${monthLabel(to)} já tem valores. Exclua o mês antes de copiar por cima.`);
        if ((await fromBills(company.id, [to])).length > 0) throw new HttpError(409, `${monthLabel(to)} é a soma das contas do Caixa. Para usar totais no lugar, abra o mês e escolha digitar os totais.`);
        await inTransaction(async (conn) => {
            const [details] = await conn.execute('SELECT * FROM entry_details WHERE entry_id = ?', [source.id]);
            const entryId = await saveEntry(conn, company.id, to, fullColumns(source), `Copiado de ${monthLabel(from)}`);
            await replaceDetails(conn, company.id, entryId, details);
        });
        await logAction(req.user, 'MES_COPIADO', `${monthLabel(from)} copiado para ${monthLabel(to)} em ${company.name}.`);
        res.json({ success: true });
    }));

    router.delete('/entries', route(async (req, res) => {
        const company = await access.assertCompany(req.user, req.query.companyId);
        const month = monthKey(req.query.month);
        const entry = await findEntry(company.id, month);
        if (!entry) throw new HttpError(404, `${monthLabel(month)} não tem lançamento.`);
        await inTransaction(async (conn) => {
            await conn.execute('DELETE FROM entry_details WHERE entry_id = ?', [entry.id]);
            await conn.execute('DELETE FROM monthly_entries WHERE id = ?', [entry.id]);
        });
        await logAction(req.user, 'MES_EXCLUIDO', `Lançamento de ${monthLabel(month)} excluído em ${company.name}.`);
        // Sem os totais, o mês volta a ser a soma das contas, se houver.
        res.json({ success: true, origem: (await fromBills(company.id, [month])).length > 0 ? 'contas' : null });
    }));

    // ------------------------------------------------------------------ importação

    const ensureCategories = async (conn, list) => {
        const ids = new Map();
        for (const { name, type, dre_line = null } of list) {
            const find = async () => (await conn.execute('SELECT id FROM categories WHERE name = ? AND type = ? LIMIT 1', [name, type]))[0][0];
            let row = await find();
            if (!row) {
                await conn.execute('INSERT IGNORE INTO categories (name, type, dre_line) VALUES (?, ?, ?)', [name, type, dre_line]);
                row = await find();
            }
            ids.set(name, row.id);
        }
        return ids;
    };

    const fileOf = (req) => {
        if (!req.file) throw new HttpError(400, 'Escolha um arquivo.');
        // multer entrega o nome em latin1; os arquivos têm acento.
        return { buffer: req.file.buffer, name: Buffer.from(req.file.originalname, 'latin1').toString('utf8') };
    };

    router.post('/import/dre', upload.single('file'), route(async (req, res) => {
        const company = await access.assertCompany(req.user, req.body.companyId);
        const file = fileOf(req);
        let data;
        try { data = await readFile('dre', file.buffer, file.name); } catch (e) { throw e.status ? e : new HttpError(400, 'Não consegui abrir este arquivo. Ele é um Excel ou CSV?'); }
        if (data.months.length === 0) throw new HttpError(400, 'Não reconheci nenhuma conta de DRE neste arquivo. Confira se é a DRE em Excel ou CSV.');
        await assertCanOverwrite(company.id, data.months.map((m) => m.period), isConfirmed(req.body.confirm));

        await inTransaction(async (conn) => {
            const ids = await ensureCategories(conn, Object.values(dreSpreadsheet.CATEGORIES));
            for (const month of data.months) {
                // As colunas que a DRE não traz são zeradas: somar com as antigas contaria imposto em dobro.
                const { patrimonial_movements: _keep, ...columns } = fullColumns(month.columns);
                const entryId = await saveEntry(conn, company.id, month.period, columns, `DRE importada (${data.year})`);
                await replaceDetails(conn, company.id, entryId, month.details.map((d) => ({ ...d, category_id: ids.get(d.category) })));
            }
        });
        await logAction(req.user, 'IMPORTACAO_DRE', `DRE de ${data.year} importada em ${company.name}: ${data.months.map((m) => monthLabel(m.period)).join(', ')}.`);
        res.json({
            success: true, tipo: 'dre', ano: data.year, anual: data.annual, ignoradas: data.ignored,
            meses: data.months.map((m) => ({ mes: m.period, ...entryTotals(m.columns) })),
        });
    }));

    /** Lê o balancete e diz onde cada conta entraria. Não grava nada: a tela mostra para conferir. */
    router.post('/import/balancete/ler', upload.single('file'), route(async (req, res) => {
        const company = await access.assertCompany(req.user, req.body.companyId);
        const file = fileOf(req);
        const { cnpj, avisos, ...reading } = await readFile('balancete', file.buffer, file.name);
        const own = digits(company.tax_id);
        const other = cnpj && own.length === 14 && digits(cnpj) !== own;
        res.json({ ...reading, avisos: other ? [`O arquivo é do CNPJ ${cnpj}, diferente do cadastro de ${company.name}.`, ...avisos] : avisos });
    }));

    /**
     * Grava o balancete já conferido. Corpo: arquivo, companyId, period (mês), escolhas ({ id da conta: linha }) e confirm.
     * Os valores são lidos de novo do arquivo; da tela só vem para onde vai cada conta.
     */
    router.post('/import/balancete', upload.single('file'), route(async (req, res) => {
        const company = await access.assertCompany(req.user, req.body.companyId);
        const file = fileOf(req);
        let choices;
        try { choices = JSON.parse(req.body.escolhas || '{}'); } catch { choices = null; }
        if (!choices || typeof choices !== 'object' || Array.isArray(choices)) throw new HttpError(400, 'Não entendi as escolhas das contas. Leia o arquivo de novo.');
        const reading = await readFile('balancete', file.buffer, file.name);
        const month = req.body.period ? monthKey(req.body.period) : reading.mes_certo ? reading.mes : null;
        if (!month) throw new HttpError(400, 'O arquivo não diz de que mês ele é. Escolha o mês.');
        const { columns, details } = balancete.resolve(reading, choices);
        await assertCanOverwrite(company.id, [month], isConfirmed(req.body.confirm));

        await inTransaction(async (conn) => {
            const used = [...new Map(details.map((d) => [d.line, { name: BALANCETE_CATEGORIES[d.line], type: lineOf(d.type, d.line).type, dre_line: d.line }])).values()];
            const ids = await ensureCategories(conn, used);
            const entryId = await saveEntry(conn, company.id, month, fullColumns(columns), 'Balancete importado');
            await replaceDetails(conn, company.id, entryId, details.map((d) => ({ ...d, category_id: ids.get(BALANCETE_CATEGORIES[d.line]) })));
        });
        const changed = Object.keys(choices).length;
        await logAction(req.user, 'IMPORTACAO_BALANCETE', `Balancete de ${monthLabel(month)} importado em ${company.name}: ${details.length} contas${changed > 0 ? `, ${changed} com lugar escolhido na conferência` : ''}.`);
        res.json({ success: true, tipo: 'balancete', meses: [{ mes: month, ...entryTotals(columns) }], contas: details.length });
    }));

    return router;
};
