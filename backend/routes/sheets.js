'use strict';

/** Central de planilhas: baixar o modelo, ver o que vai mudar e gravar. Os meses (balancete e DRE) ficam em routes/imports.js. */

const express = require('express');
const { HttpError, route } = require('../lib/http');
const { isStaff, extrasOf, EXTRAS } = require('../services/security/access');
const { KINDS, canUse } = require('../services/sheets/kinds');
const { plan, preview, apply, CODE } = require('../services/sheets/engine');
const { readFile, fileOf } = require('../services/import/reader');
const { inTransaction } = require('../services/finance/ledger');
const { createUploads } = require('../services/uploads');

module.exports = function createSheetsRouter({ pool, access, upload, logAction }) {
    const router = express.Router();
    const uploads = createUploads(pool);

    /** O tipo pedido e o que ele precisa para trabalhar, com o acesso conferido. */
    const open = async (req, params) => {
        const kind = Object.hasOwn(KINDS, req.params.kind) ? KINDS[req.params.kind] : null;
        if (!kind) throw new HttpError(404, 'Este tipo de planilha não existe.');
        if (!canUse(kind, req.user)) throw new HttpError(403, 'Quem cadastra empresas é a contabilidade.');
        if (kind.scope === 'office') return { kind, base: { user: req.user, companies: await access.visibleCompanies(req.user) } };
        const company = await access.assertCompany(req.user, params.companyId);
        if (kind.extra && !extrasOf(company)[kind.extra]) throw Object.assign(new HttpError(403, `${EXTRAS[kind.extra]} é um extra e não está ligado nesta empresa.`), { code: 'EXTRA_DESLIGADO' });
        return { kind, base: { user: req.user, company } };
    };

    /** O que dá para cadastrar por planilha e quando foi o último envio de cada um. */
    router.get('/sheets', route(async (req, res) => {
        const company = req.query.companyId ? await access.assertCompany(req.user, req.query.companyId) : null;
        const [rows] = await pool.query(
            `SELECT l.kind, l.file_name, l.detail, l.user_name, l.created_at FROM upload_log l
             JOIN (SELECT MAX(id) AS id FROM upload_log WHERE ${company ? 'company_id = ?' : 'FALSE'} OR (company_id IS NULL AND ${req.user.office_id ? 'office_id = ?' : 'user_id = ?'}) GROUP BY kind) last ON last.id = l.id`,
            [...(company ? [company.id] : []), req.user.office_id ?? req.user.id],
        );
        const last = new Map(rows.map((r) => [r.kind, { arquivo: r.file_name, detalhe: r.detail, quem: r.user_name, quando: r.created_at }]));
        const extras = company ? extrasOf(company) : {};
        res.json({
            meses: { ultimo: last.get('meses') ?? null },
            tipos: Object.values(KINDS).filter((k) => canUse(k, req.user)).map((k) => ({
                id: k.id, label: k.label, about: k.about, scope: k.scope, extra: k.extra ?? null, ligado: !k.extra || Boolean(extras[k.extra]), ultimo: last.get(k.id) ?? null,
            })),
        });
    }));

    /** O modelo em dados: a tela monta o Excel. Com `filled=1`, já vem com o que está cadastrado. */
    router.get('/sheets/:kind/model', route(async (req, res) => {
        const { kind, base } = await open(req, req.query);
        const ctx = { ...base, conn: pool };
        const choices = kind.choices ? await kind.choices(ctx) : {};
        const state = kind.prepare ? await kind.prepare(ctx) : {};
        const filled = req.query.filled === '1' && !kind.onlyNew;
        const abas = [];
        for (const tab of kind.tabs) {
            const rows = await tab.load(ctx, state);
            const labelOf = (c, v) => (c.type === 'escolha' ? (choices[c.key] ?? c.choices ?? []).find((x) => String(x.value) === String(v))?.label ?? '' : v ?? '');
            abas.push({
                nome: tab.name, cadastrados: kind.onlyNew ? 0 : rows.length,
                colunas: tab.columns.map((c) => ({ key: c.key, title: c.title, type: c.type, decimals: c.decimals ?? 2, required: Boolean(c.required), width: c.width, hint: c.hint ?? null, example: c.example ?? '', choices: c.type === 'escolha' ? (choices[c.key] ?? c.choices ?? []).map((x) => x.label) : null })),
                linhas: filled ? rows.map((r) => [r.id, ...tab.columns.map((c) => labelOf(c, r.values[c.key]))]) : [],
            });
        }
        res.json({ id: kind.id, label: kind.label, empresa: base.company ? base.company.trade_name || base.company.name : null, codigo: CODE, so_novas: Boolean(kind.onlyNew), abas });
    }));

    /** Lê a planilha e mostra o que ela mudaria. Não grava. */
    router.post('/sheets/:kind/read', upload.single('file'), route(async (req, res) => {
        const { kind, base } = await open(req, req.body);
        const file = fileOf(req);
        const sheets = await readFile('tabela', file.buffer, file.name);
        res.json(preview(await plan(kind, sheets, { ...base, conn: pool })));
    }));

    /** Mesmo arquivo de novo, com a assinatura do que foi mostrado. Linhas com erro só ficam de fora se a pessoa aceitar. */
    router.post('/sheets/:kind/apply', upload.single('file'), route(async (req, res) => {
        const { kind, base } = await open(req, req.body);
        const file = fileOf(req);
        const sheets = await readFile('tabela', file.buffer, file.name);
        const done = await inTransaction(pool, async (conn) => {
            const ctx = { ...base, conn };
            const planned = await plan(kind, sheets, ctx);
            if (planned.assinatura !== req.body.assinatura) throw Object.assign(new HttpError(409, 'O cadastro ou o arquivo mudou depois da conferência. Confira de novo.'), { code: 'PLANILHA_MUDOU' });
            const errors = planned.abas.flatMap((a) => a.linhas).filter((l) => l.situacao === 'erro').length;
            if (errors > 0 && req.body.so_certas !== '1') throw new HttpError(400, `${errors} linha(s) têm erro. Corrija no arquivo ou grave só as certas.`);
            const result = await apply(kind, planned, ctx);
            if (result.novos + result.mudados === 0) throw new HttpError(400, 'Não há nada novo para gravar nesta planilha.');
            return { ...result, fora: errors };
        });
        const detail = [`${done.novos} ${done.novos === 1 ? 'novo' : 'novos'}`, `${done.mudados} ${done.mudados === 1 ? 'alterado' : 'alterados'}`].join(', ');
        await uploads.record(req.user, { company: base.company, kind: kind.id, fileName: file.name, detail });
        await logAction(req.user, 'PLANILHA_ENVIADA', `Planilha de ${kind.label.toLowerCase()}${base.company ? ` em ${base.company.name}` : ''}: ${detail}.`, base.company ? { companyId: base.company.id } : { officeId: isStaff(req.user) ? req.user.office_id : null });
        res.json(done);
    }));

    return router;
};
