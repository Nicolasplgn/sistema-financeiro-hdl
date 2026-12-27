'use strict';

/**
 * Importação de balancetes e DREs, um ou muitos de uma vez. O arquivo é lido e fica em
 * espera; a pessoa confere empresa, mês e contas; só então o mês é gravado, com
 * exatamente o que a tela mostrou.
 */

const express = require('express');
const { HttpError, route, text, idOrNull, monthKey } = require('../lib/http');
const { canWriteBooks, isStaff } = require('../services/security/access');
const { createBooks, monthLabel, isConfirmed } = require('../services/finance/books');
const { entryTotals } = require('../services/finance/totals');
const { lineOf } = require('../services/finance/lines');
const balancete = require('../services/import/balancete');
const { readFile, fileOf } = require('../services/import/reader');
const { matchCompany, effective, countPending, applyMemory, linesOf, createMemory } = require('../services/import/drafts');
const { createUploads } = require('../services/uploads');

const HOW = {
    filial: 'O CNPJ do arquivo é de outra unidade da mesma empresa. Confirme se é esta.',
    nome: 'O arquivo não traz CNPJ. Reconheci a empresa pelo nome; confirme se é esta.',
    desconhecido: 'O CNPJ do arquivo não é de nenhuma empresa cadastrada aqui.',
    repetido: 'Há mais de uma empresa cadastrada com o CNPJ do arquivo. Escolha qual é.',
    'sem-cnpj': 'O arquivo não diz de que empresa é.',
};
const LIMIT = 300;
const brl = (v) => Number(v).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' }).replace(/\u00a0/g, ' ');
const same = (a, b) => String(a ?? '') === String(b ?? '');

module.exports = function createImportsRouter({ pool, access, upload, logAction }) {
    const router = express.Router();
    const books = createBooks(pool);
    const memory = createMemory(pool);
    const uploads = createUploads(pool);

    const parse = (row) => ({ ...row, reading: JSON.parse(row.reading), choices: JSON.parse(row.choices), month: row.month ? String(row.month).slice(0, 7) : null });
    const officeId = (user) => (isStaff(user) ? user.office_id : null);

    /** Com empresa, vale o acesso a ela. Sem empresa, é de quem enviou ou da equipe do mesmo escritório. */
    const canOpen = (user, draft, company) => (draft.company_id
        ? Boolean(company) && canWriteBooks(user, company)
        : same(draft.office_id, officeId(user)) && (Boolean(draft.office_id) || same(draft.created_by, user.id)));

    const companyOf = async (user, id) => {
        if (!id) return null;
        try { return await access.assertCompany(user, id); } catch (e) { if (e.status) return null; throw e; }
    };

    const load = async (user, id) => {
        const [rows] = await pool.query('SELECT * FROM import_drafts WHERE id = ?', [idOrNull(id) ?? 0]);
        const company = rows.length > 0 ? await companyOf(user, rows[0].company_id) : null;
        // Mesma resposta para "não existe" e "é de outro".
        if (rows.length === 0 || !canOpen(user, rows[0], company)) throw new HttpError(404, 'Este arquivo não está mais na lista. Envie de novo.');
        return { draft: parse(rows[0]), company };
    };

    /** O que falta neste arquivo e se ele já pode ser gravado sem perguntar nada. */
    const describe = (draft, company, { filled, repeated }) => {
        const contas = effective(draft.reading, draft.choices);
        const noLine = contas.filter((c) => !c.linha).length;
        const pending = contas.filter((c) => c.conferir).length;
        const resolved = noLine === 0 ? entryTotals(balancete.resolve(draft.reading, linesOf(draft.choices)).columns) : null;
        // A DRE pronta diz o próprio lucro: se a soma das contas não chega nele, alguma está no lugar errado.
        const stated = draft.reading.lucro_arquivo ?? null;
        const off = resolved && stated !== null && Math.abs(resolved.lucro_liquido - stated) > 0.05;
        const avisos = [...draft.reading.avisos, ...(off ? [`O arquivo diz que o lucro é ${brl(stated)}, e a soma das contas dá ${brl(resolved.lucro_liquido)}. Confira onde cada conta entra.`] : []), ...(repeated ? ['Há outro arquivo desta empresa e deste mês na lista. Grave só um.'] : [])];
        const falta = !company || !draft.company_sure ? 'empresa' : !draft.month || !draft.month_sure ? 'mes' : pending > 0 ? 'contas' : null;
        let totais = null;
        if (resolved) {
            const t = resolved;
            totais = { faturamento: t.faturamento, impostos: t.impostos, compras: t.compras, despesas: t.despesas, outras_receitas: t.outras_receitas, receita_liquida: t.receita_liquida, lucro_liquido: t.lucro_liquido };
        }
        return {
            id: draft.id, versao: draft.version, tipo: draft.reading.tipo ?? 'balancete', lucro_arquivo: stated, arquivo: draft.file_name, enviado: draft.created_at,
            empresa: company ? { id: company.id, nome: company.trade_name || company.name, razao: company.name } : null,
            empresa_certa: Boolean(draft.company_sure), empresa_nota: draft.company_sure ? null : HOW[draft.reading.como] ?? null, cnpj: draft.reading.cnpj,
            mes: draft.month, mes_certo: Boolean(draft.month_sure), avisos, contas_total: contas.length,
            conferir: pending, sem_lugar: noLine, lembradas: contas.filter((c) => c.origem === 'memoria').length,
            ocupado: filled, repetido: repeated, falta, pronto: !falta && noLine === 0 && !filled && avisos.length === 0, totais,
        };
    };

    /** Situação de cada arquivo da lista: mês já lançado e arquivos repetidos. */
    const describeAll = async (list) => {
        const known = list.filter((x) => x.company && x.draft.month);
        const ids = [...new Set(known.map((x) => x.company.id))];
        const taken = new Set((ids.length > 0 ? await books.months.entries(ids) : []).map((e) => `${e.company_id}|${String(e.period_start).slice(0, 7)}`));
        const key = (x) => `${x.company?.id}|${x.draft.month}`;
        const count = known.reduce((m, x) => m.set(key(x), (m.get(key(x)) ?? 0) + 1), new Map());
        return list.map((x) => describe(x.draft, x.company, { filled: taken.has(key(x)), repeated: (count.get(key(x)) ?? 0) > 1 }));
    };

    const listOf = async (user, companyId = null) => {
        const companies = (await access.visibleCompanies(user)).filter((c) => canWriteBooks(user, c));
        const byId = new Map(companies.map((c) => [String(c.id), c]));
        const ids = companies.map((c) => c.id);
        const [rows] = await pool.query(
            `SELECT * FROM import_drafts WHERE ${companyId ? 'company_id = ?' : '(company_id IN (?) OR (company_id IS NULL AND (created_by = ? OR office_id = ?)))'} ORDER BY id LIMIT ${LIMIT}`,
            companyId ? [companyId] : [ids.length > 0 ? ids : [0], user.id, officeId(user) ?? 0],
        );
        return rows.map((r) => ({ draft: parse(r), company: byId.get(String(r.company_id)) ?? null })).filter((x) => canOpen(user, x.draft, x.company));
    };

    const single = async (user, { draft, company }) => {
        const all = company ? await listOf(user, company.id) : [{ draft, company }];
        const info = (await describeAll(all)).find((x) => same(x.id, draft.id));
        return { ...info, contas: effective(draft.reading, draft.choices), confere: draft.reading.confere };
    };

    router.get('/imports', route(async (req, res) => {
        const company = req.query.companyId ? await access.assertBooks(req.user, req.query.companyId) : null;
        res.json(await describeAll(await listOf(req.user, company?.id)));
    }));

    /**
     * Escolher o lugar de uma conta vale para os outros arquivos abertos da mesma
     * empresa: numa DRE de 12 meses, a pessoa responde uma vez só.
     */
    const spread = async (user, companyId) => {
        const drafts = (await listOf(user, companyId)).map((x) => x.draft);
        const all = memory.known(await memory.load(companyId), drafts);
        for (const d of drafts) {
            const choices = applyMemory(d.reading, d.choices, all);
            if (JSON.stringify(choices) === JSON.stringify(d.choices)) continue;
            await pool.query('UPDATE import_drafts SET choices = ?, pending = ?, version = version + 1 WHERE id = ? AND version = ?', [JSON.stringify(choices), countPending(d.reading, choices), d.id, d.version]);
        }
    };

    /** Lê um arquivo e deixa em espera; uma DRE com vários meses vira um item por mês. Com `companyId`, é da empresa que a pessoa tem aberta. */
    router.post('/imports', upload.single('file'), route(async (req, res) => {
        const chosen = req.body.companyId ? await access.assertBooks(req.user, req.body.companyId) : null;
        const mine = (await access.visibleCompanies(req.user)).filter((c) => canWriteBooks(req.user, c));
        if (!chosen && mine.length === 0) throw new HttpError(400, 'Cadastre a empresa antes de enviar o arquivo dela.');
        const file = fileOf(req);
        const readings = await readFile('contabil', file.buffer, file.name);
        const found = matchCompany(readings[0], file.name, chosen ? [chosen] : mine);
        const company = chosen ?? found.company;
        const sure = Boolean(chosen) || found.sure;
        const ids = [];
        const known = await memory.load(company?.id);
        for (const reading of readings) {
            // Não diz de quem é o CNPJ do arquivo: pode ser de cliente de outro escritório.
            if (chosen && reading.cnpj && chosen.tax_id && !found.company) reading.avisos.unshift(`O arquivo é do CNPJ ${reading.cnpj}, diferente do cadastro de ${chosen.trade_name || chosen.name}.`);
            reading.como = found.how;
            const choices = applyMemory(reading, {}, known);
            const [r] = await pool.query('INSERT INTO import_drafts SET ?', [{
                office_id: officeId(req.user), company_id: company?.id ?? null, company_sure: sure ? 1 : 0,
                month: reading.mes ? `${reading.mes}-01` : null, month_sure: reading.mes && reading.mes_certo ? 1 : 0,
                file_name: file.name.slice(0, 255), reading: JSON.stringify(reading), choices: JSON.stringify(choices), pending: countPending(reading, choices), created_by: req.user.id,
            }]);
            ids.push(String(r.insertId));
        }
        if (company) await spread(req.user, company.id);
        const list = company ? await listOf(req.user, company.id) : await Promise.all(ids.map((id) => load(req.user, id)));
        res.json({ itens: (await describeAll(list)).filter((x) => ids.includes(String(x.id))) });
    }));

    router.get('/imports/:id', route(async (req, res) => res.json(await single(req.user, await load(req.user, req.params.id)))));

    const stale = () => Object.assign(new HttpError(409, 'Outra pessoa mudou este arquivo enquanto você conferia. Abra de novo para ver como ficou.'), { code: 'VERSAO_ANTIGA' });

    /** Corpo: { versao, companyId?, mes?, escolhas?: { id da conta: linha, ou null para voltar à sugestão } }. */
    router.put('/imports/:id', route(async (req, res) => {
        const { draft, company } = await load(req.user, req.params.id);
        if (Number(req.body.versao) !== draft.version) throw stale();
        let { choices } = draft;
        const changes = {};
        if (req.body.companyId !== undefined) {
            const next = await access.assertBooks(req.user, req.body.companyId);
            changes.company_id = next.id;
            changes.company_sure = 1;
            if (!same(next.id, company?.id)) choices = applyMemory(draft.reading, choices, await memory.load(next.id));
        }
        if (req.body.mes !== undefined) { changes.month = `${monthKey(req.body.mes)}-01`; changes.month_sure = 1; }
        if (req.body.escolhas !== undefined) {
            if (!req.body.escolhas || typeof req.body.escolhas !== 'object' || Array.isArray(req.body.escolhas)) throw new HttpError(400, 'Não entendi as escolhas das contas.');
            const known = new Set(draft.reading.contas.map((c) => c.id));
            choices = { ...choices };
            for (const [id, line] of Object.entries(req.body.escolhas)) {
                if (!known.has(id)) throw new HttpError(400, 'Uma das contas não é deste arquivo.');
                if (line === null) { delete choices[id]; continue; }
                if (line !== balancete.OUT && !(lineOf('REVENUE', line) ?? lineOf('EXPENSE', line))?.column) throw new HttpError(400, 'Escolha uma linha válida do resultado.');
                choices[id] = { line, by: 'pessoa' };
            }
        }
        const [r] = await pool.query('UPDATE import_drafts SET ?, version = version + 1 WHERE id = ? AND version = ?',
            [{ ...changes, choices: JSON.stringify(choices), pending: countPending(draft.reading, choices) }, draft.id, draft.version]);
        if (r.affectedRows === 0) throw stale();
        const owner = changes.company_id ?? company?.id;
        if (owner && (req.body.escolhas !== undefined || changes.company_id)) await spread(req.user, owner);
        res.json(await single(req.user, await load(req.user, draft.id)));
    }));

    router.delete('/imports/:id', route(async (req, res) => {
        const { draft } = await load(req.user, req.params.id);
        await pool.query('DELETE FROM import_drafts WHERE id = ?', [draft.id]);
        res.json({ success: true });
    }));

    /** Grava um arquivo conferido. `version` garante que o gravado é o que a pessoa viu. */
    const save = async (user, id, { versao, confirm }) => {
        const { draft, company } = await load(user, id);
        if (Number(versao) !== draft.version) throw stale();
        if (!company || !draft.company_sure) throw new HttpError(400, 'Falta dizer de que empresa é o arquivo.');
        await access.assertBooks(user, company.id);
        if (!draft.month || !draft.month_sure) throw new HttpError(400, 'Falta dizer de que mês é o arquivo.');
        const resolved = balancete.resolve(draft.reading, linesOf(draft.choices));
        await books.assertCanOverwrite(company.id, [draft.month], isConfirmed(confirm));
        const learned = await books.inTransaction(async (conn) => {
            const [gone] = await conn.query('DELETE FROM import_drafts WHERE id = ? AND version = ?', [draft.id, draft.version]);
            if (gone.affectedRows === 0) throw stale();
            await books.saveBalancete(conn, company.id, draft.month, resolved);
            return memory.learn(conn, company.id, draft.reading, draft.choices, user.id);
        });
        const kind = draft.reading.tipo === 'dre' ? 'DRE' : 'Balancete';
        await uploads.record(user, { company, kind: 'meses', fileName: draft.file_name, detail: `${kind} de ${monthLabel(draft.month)}` });
        await logAction(user, 'IMPORTACAO_BALANCETE', `${kind} de ${monthLabel(draft.month)} importad${kind === 'DRE' ? 'a' : 'o'} em ${company.name}: ${resolved.details.length} contas${learned > 0 ? `, ${learned} com lugar escolhido na conferência` : ''}.`, { companyId: company.id });
        return { id: draft.id, empresa: { id: company.id, nome: company.trade_name || company.name }, mes: draft.month, contas: resolved.details.length, lembradas: learned, ...entryTotals(resolved.columns) };
    };

    router.post('/imports/:id/gravar', route(async (req, res) => res.json(await save(req.user, req.params.id, req.body ?? {}))));

    /** Grava de uma vez os que não têm nada a perguntar. Cada um por si: um que falha não segura os outros. */
    router.post('/imports/gravar-prontos', route(async (req, res) => {
        const wanted = Array.isArray(req.body?.itens) ? req.body.itens.slice(0, LIMIT) : [];
        if (wanted.length === 0) throw new HttpError(400, 'Nenhum arquivo para gravar.');
        const ready = new Map((await describeAll(await listOf(req.user))).filter((x) => x.pronto).map((x) => [String(x.id), x]));
        const gravados = [];
        const recusados = [];
        for (const item of wanted) {
            const info = ready.get(String(item?.id));
            if (!info) { recusados.push({ id: item?.id, arquivo: null, motivo: 'Este arquivo ainda tem algo a conferir.' }); continue; }
            try { gravados.push(await save(req.user, info.id, { versao: item.versao })); } catch (e) {
                if (!e.status) console.error('[imports/gravar-prontos]', e);
                recusados.push({ id: info.id, arquivo: text(info.arquivo), motivo: e.status ? e.message : 'O servidor não conseguiu gravar este arquivo.' });
            }
        }
        res.json({ gravados, recusados });
    }));

    return router;
};
