'use strict';

/** Cadastros: empresas, grupos, parceiros, categorias, histórico e consulta de CNPJ. */

const express = require('express');
const axios = require('axios');
const { HttpError, route, text, idOrNull } = require('../lib/http');
const { cnpjKey, isCnpj } = require('../lib/cnpj');
const { isAdmin, isStaff, forScreen, extrasOf } = require('../services/security/access');
const { SYSTEMS, companyValues, assertNewCnpj, createCompany } = require('../services/companies');
const { LINES, lineOf } = require('../services/finance/lines');

const PARTNER_TYPES = new Set(['CLIENT', 'SUPPLIER', 'BOTH']);
const TYPES = new Set(['REVENUE', 'EXPENSE']);
/** Erro de chave única do MySQL vira uma frase que a pessoa entende. */
const friendlyDuplicate = (message) => (error) => {
    if (error.code === 'ER_DUP_ENTRY') throw new HttpError(409, message);
    throw error;
};

module.exports = function createRegistryRouter({ pool, access, logAction }) {
    const router = express.Router();

    router.get('/utils/cnpj/:cnpj', route(async (req, res) => {
        const cnpj = cnpjKey(req.params.cnpj);
        if (!isCnpj(cnpj)) throw new HttpError(400, 'O CNPJ precisa ter 14 posições.');
        let data;
        try {
            ({ data } = await axios.get(`https://brasilapi.com.br/api/cnpj/v1/${cnpj}`, { timeout: 15000 }));
        } catch (error) {
            if (error.response?.status === 404) throw new HttpError(404, 'CNPJ não encontrado na Receita.');
            throw new HttpError(502, 'A consulta de CNPJ está fora do ar. Preencha os dados à mão.');
        }
        res.json({
            taxId: cnpj,
            name: data.razao_social,
            tradeName: data.nome_fantasia || data.razao_social,
            taxRegime: data.opcao_pelo_simples ? 'SIMPLES' : 'LUCRO_PRESUMIDO',
            phone: data.ddd_telefone_1 || '',
        });
    }));

    // ------------------------------------------------------------------ grupos
    // O grupo é do escritório inteiro ou, sem escritório, de quem o criou.
    const groupScope = (user) => (isAdmin(user) ? ['1 = 1', []] : isStaff(user) ? ['office_id = ?', [user.office_id]] : ['office_id IS NULL AND owner_id = ?', [user.id]]);

    const loadGroup = async (user, id) => {
        const [where, values] = groupScope(user);
        const [rows] = await pool.query(`SELECT * FROM company_groups WHERE id = ? AND ${where}`, [Number(id) || 0, ...values]);
        if (rows.length === 0) throw new HttpError(404, 'Grupo não encontrado.');
        return rows[0];
    };

    router.get('/groups', route(async (req, res) => {
        const [where, values] = groupScope(req.user);
        const [rows] = await pool.query(`SELECT * FROM company_groups WHERE ${where} ORDER BY name`, values);
        res.json(rows);
    }));

    router.post('/groups', route(async (req, res) => {
        const name = text(req.body.name, 120);
        if (!name) throw new HttpError(400, 'Informe o nome do grupo.');
        const [where, values] = groupScope(req.user);
        const [same] = await pool.query(`SELECT id FROM company_groups WHERE name = ? AND ${where} LIMIT 1`, [name, ...values]);
        if (same.length > 0) throw new HttpError(409, 'Já existe um grupo com este nome.');
        const [r] = await pool.execute(
            'INSERT INTO company_groups (name, description, owner_id, office_id) VALUES (?, ?, ?, ?)',
            [name, text(req.body.description, 500) || null, req.user.id, isStaff(req.user) ? req.user.office_id : null],
        );
        await logAction(req.user, 'GRUPO_CRIADO', `Grupo ${name} criado.`, { officeId: isStaff(req.user) ? req.user.office_id : null });
        res.json({ id: r.insertId });
    }));

    router.delete('/groups/:id', route(async (req, res) => {
        const group = await loadGroup(req.user, req.params.id);
        await pool.execute('UPDATE companies SET group_id = NULL WHERE group_id = ?', [group.id]);
        await pool.execute('DELETE FROM company_groups WHERE id = ?', [group.id]);
        await logAction(req.user, 'GRUPO_EXCLUIDO', `Grupo ${group.name} excluído; as empresas continuam cadastradas.`, { officeId: group.office_id });
        res.json({ success: true });
    }));

    // ------------------------------------------------------------------ empresas
    router.get('/accounting-systems', route(async (req, res) => res.json(SYSTEMS)));

    /** Só quem vende o sistema muda extras de empresa sem escritório; no escritório, a equipe, dentro do que contratou. */
    const extraValues = (user, body, company) => {
        if (!body.extras || !(isAdmin(user) || (isStaff(user) && company.office_id))) return {};
        return Object.fromEntries(['precos', 'caixa'].filter((k) => typeof body.extras[k] === 'boolean').map((k) => [`extra_${k}`, body.extras[k] ? 1 : 0]));
    };

    router.get('/companies', route(async (req, res) => res.json((await access.visibleCompanies(req.user)).map((c) => forScreen(req.user, c)))));

    router.post('/companies', route(async (req, res) => {
        const staff = isStaff(req.user);
        const officeId = staff ? req.user.office_id : isAdmin(req.user) ? idOrNull(req.body.office_id) : null;
        const values = { ...await companyValues(req.user, req.body, {}, loadGroup), owner_id: req.user.id, office_id: officeId };
        Object.assign(values, extraValues(req.user, req.body, values));
        const conn = await pool.getConnection();
        let id;
        try {
            await conn.beginTransaction();
            id = await createCompany(conn, req.user, values);
            await conn.commit();
        } catch (error) {
            await conn.rollback();
            throw error;
        } finally {
            conn.release();
        }
        await logAction(req.user, 'EMPRESA_CRIADA', `Empresa ${values.name} criada.`, { officeId });
        res.json({ id });
    }));

    /** A empresa passou para um escritório: quem cuidava dela continua vendo, agora como cliente. */
    const keepOwnerReading = async (company) => {
        const [[owner]] = await pool.query("SELECT id, company_id, office_id FROM users WHERE id = ? AND role = 'ADMIN'", [company.owner_id]);
        if (!owner || owner.office_id || owner.company_id) return;
        const [[{ total }]] = await pool.query('SELECT COUNT(*) AS total FROM companies WHERE owner_id = ? AND office_id IS NULL', [owner.id]);
        await pool.query("UPDATE users SET company_id = ?, role = ? WHERE id = ?", [company.id, total > 0 ? 'ADMIN' : 'MANAGER', owner.id]);
    };

    /**
     * A empresa saiu de um escritório. Quem a cadastrou por ele não pode virar dono: sem escritório,
     * o dono vê tudo. Só continua dono quem é o próprio cliente; senão, fica com o administrador do sistema.
     */
    const ownerAfterLeaving = async (company, nextOffice, adminId) => {
        const [[client]] = await pool.query('SELECT id FROM users WHERE id = ? AND company_id = ? AND office_id IS NULL', [company.owner_id, company.id]);
        return client ? client.id : nextOffice ? null : adminId;
    };

    router.put('/companies/:id', route(async (req, res) => {
        const company = await access.assertManage(req.user, req.params.id);
        const values = { ...await companyValues(req.user, req.body, company, loadGroup), ...extraValues(req.user, req.body, company) };
        if (isAdmin(req.user) && req.body.office_id !== undefined) {
            values.office_id = idOrNull(req.body.office_id);
            if (values.office_id && !(await pool.query('SELECT id FROM offices WHERE id = ?', [values.office_id]))[0].length) throw new HttpError(400, 'Escritório não encontrado.');
            if (String(values.office_id) !== String(company.office_id ?? null)) {
                values.group_id = null;
                if (company.office_id) values.owner_id = await ownerAfterLeaving(company, values.office_id, req.user.id);
            }
        }
        await assertNewCnpj(pool, { ...company, ...values }, company.id);
        await pool.query('UPDATE companies SET ? WHERE id = ?', [values, company.id]);
        if (values.office_id && !company.office_id) await keepOwnerReading(company);
        const changed = ['precos', 'caixa'].filter((k) => values[`extra_${k}`] !== undefined && Number(company[`extra_${k}`] ?? 1) !== values[`extra_${k}`]);
        await logAction(req.user, 'EMPRESA_ALTERADA', `Empresa ${values.name} alterada.${changed.map((k) => ` ${k === 'precos' ? 'Preços' : 'Caixa'} ${values[`extra_${k}`] ? 'ligado' : 'desligado'}.`).join('')}`, { companyId: company.id });
        res.json({ success: true, extras: extrasOf({ ...company, ...values }) });
    }));

    router.delete('/companies/:id', route(async (req, res) => {
        const company = await access.assertCompany(req.user, req.params.id);
        const allowed = isAdmin(req.user) || (company.office_id ? isStaff(req.user) && req.user.role === 'ADMIN' : String(company.owner_id) === String(req.user.id));
        if (!allowed) throw new HttpError(403, company.office_id ? 'Só o administrador do escritório pode excluir a empresa.' : 'Só o dono da empresa pode excluí-la.');
        // Exclusão definitiva: a tela manda o nome digitado e o servidor confere.
        if (text(req.body?.confirm, 150) !== company.name) throw new HttpError(400, 'Digite o nome da empresa exatamente como está para excluir.');
        const conn = await pool.getConnection();
        try {
            await conn.beginTransaction();
            await conn.execute('DELETE ed FROM entry_details ed JOIN monthly_entries me ON me.id = ed.entry_id WHERE me.company_id = ?', [company.id]);
            await conn.execute('DELETE pb FROM product_boms pb JOIN products p ON p.id = pb.product_id WHERE p.company_id = ?', [company.id]);
            await conn.execute('DELETE s FROM product_channel_settings s JOIN products p ON p.id = s.product_id WHERE p.company_id = ?', [company.id]);
            for (const table of ['monthly_entries', 'fixed_expenses', 'payroll_expenses', 'prolabore_expenses', 'sales_channels', 'materials', 'products', 'partners', 'budget_goals', 'pricing_settings', 'dismissed_notices', 'bills', 'bill_series', 'bank_transfers', 'bank_accounts', 'month_requests', 'account_memory', 'import_drafts', 'upload_log']) {
                await conn.query(`DELETE FROM ${table} WHERE company_id = ?`, [company.id]);
            }
            // O acesso do cliente existe só para ver esta empresa: sem ela, ficaria um login que ninguém mais administra.
            if (company.office_id) {
                await conn.execute("DELETE l FROM access_links l JOIN users u ON u.id = l.user_id WHERE u.company_id = ? AND u.office_id IS NULL AND u.role IN ('CLIENT', 'MANAGER')", [company.id]);
                await conn.execute("DELETE FROM users WHERE company_id = ? AND office_id IS NULL AND role IN ('CLIENT', 'MANAGER') AND id NOT IN (SELECT owner_id FROM companies WHERE owner_id IS NOT NULL AND id <> ?)", [company.id, company.id]);
            }
            await conn.execute('UPDATE users SET company_id = NULL WHERE company_id = ?', [company.id]);
            await conn.execute('DELETE FROM companies WHERE id = ?', [company.id]);
            await conn.commit();
        } catch (error) {
            await conn.rollback();
            throw error;
        } finally {
            conn.release();
        }
        await logAction(req.user, 'EMPRESA_EXCLUIDA', `Empresa ${company.name} excluída com todos os dados.`, { officeId: company.office_id });
        res.json({ success: true });
    }));

    // ------------------------------------------------------------------ clientes e fornecedores
    const partnerValues = (body, current = {}) => {
        const name = text(body.name, 150) || current.name;
        if (!name) throw new HttpError(400, 'Informe o nome.');
        const type = body.type ?? current.type ?? 'CLIENT';
        if (!PARTNER_TYPES.has(type)) throw new HttpError(400, 'Tipo inválido.');
        const field = (key, max) => text(body[key] === undefined ? current[key] : body[key], max) || null;
        return [name, field('tax_id', 20), type, field('phone', 20), field('email', 100)];
    };

    router.get('/partners', route(async (req, res) => {
        const company = await access.assertCompany(req.user, req.query.companyId);
        const [rows] = await pool.execute(
            `SELECT p.*, (SELECT COUNT(*) FROM entry_details ed WHERE ed.partner_id = p.id) + (SELECT COUNT(*) FROM bills b WHERE b.partner_id = p.id) AS used_in
             FROM partners p WHERE p.company_id = ? ORDER BY p.name`,
            [company.id],
        );
        res.json(rows);
    }));

    router.post('/partners', route(async (req, res) => {
        const company = await access.assertCompany(req.user, req.body.company_id);
        const values = partnerValues(req.body);
        const [r] = await pool.execute('INSERT INTO partners (company_id, name, tax_id, type, phone, email) VALUES (?, ?, ?, ?, ?, ?)', [company.id, ...values]);
        await logAction(req.user, 'PARCEIRO_CRIADO', `${values[0]} cadastrado em ${company.name}.`, { companyId: company.id });
        res.json({ success: true, id: r.insertId });
    }));

    router.put('/partners/:id', route(async (req, res) => {
        const row = await access.assertRow(req.user, 'partners', req.params.id);
        await pool.execute('UPDATE partners SET name = ?, tax_id = ?, type = ?, phone = ?, email = ? WHERE id = ?', [...partnerValues(req.body, row), row.id]);
        res.json({ success: true });
    }));

    router.delete('/partners/:id', route(async (req, res) => {
        const row = await access.assertRow(req.user, 'partners', req.params.id);
        const [[{ total }]] = await pool.execute('SELECT COUNT(*) AS total FROM entry_details WHERE partner_id = ?', [row.id]);
        const [[{ principal }]] = await pool.execute('SELECT COUNT(*) AS principal FROM monthly_entries WHERE top_client_id = ? OR top_supplier_id = ?', [row.id, row.id])
            .catch(() => [[{ principal: 0 }]]);
        if (Number(total) + Number(principal) > 0) throw new HttpError(409, `${row.name} aparece em ${Number(total) + Number(principal)} lançamento(s). Tire dos lançamentos antes de excluir.`);
        const [[{ contas }]] = await pool.execute('SELECT (SELECT COUNT(*) FROM bills WHERE partner_id = ?) + (SELECT COUNT(*) FROM bill_series WHERE partner_id = ?) AS contas', [row.id, row.id]);
        if (Number(contas) > 0) throw new HttpError(409, `${row.name} aparece em contas do Caixa. Troque ou exclua essas contas antes.`);
        await pool.execute('DELETE FROM partners WHERE id = ?', [row.id]);
        await logAction(req.user, 'PARCEIRO_EXCLUIDO', `${row.name} excluído.`, { companyId: row.company_id });
        res.json({ success: true });
    }));

    // ------------------------------------------------------------------ categorias (valem para todas as empresas)
    const saveCategory = (values, sql) => pool.execute(sql, values).catch(friendlyDuplicate('Já existe uma categoria com este nome.'));

    /** Linhas do resultado que uma categoria pode ter. */
    router.get('/dre-lines', route(async (req, res) => res.json(LINES)));

    const lineFrom = (type, id) => {
        if (!lineOf(type, id)) throw new HttpError(400, 'Escolha onde a categoria aparece no resultado.');
        return id;
    };

    router.get('/categories', route(async (req, res) => {
        const [rows] = await pool.query(
            `SELECT c.*, (SELECT COUNT(*) FROM entry_details ed WHERE ed.category_id = c.id) + (SELECT COUNT(*) FROM bills b WHERE b.category_id = c.id) AS used_in
             FROM categories c ORDER BY c.type DESC, c.name`,
        );
        res.json(rows);
    }));

    router.post('/categories', route(async (req, res) => {
        access.assertAdmin(req.user);
        const name = text(req.body.name, 100);
        if (!name) throw new HttpError(400, 'Informe o nome da categoria.');
        if (!TYPES.has(req.body.type)) throw new HttpError(400, 'Escolha se é entrada ou saída.');
        const [r] = await saveCategory([name, req.body.type, lineFrom(req.body.type, req.body.dre_line)], 'INSERT INTO categories (name, type, dre_line) VALUES (?, ?, ?)');
        await logAction(req.user, 'CATEGORIA_CRIADA', `Categoria ${name} criada.`);
        res.json({ success: true, id: r.insertId });
    }));

    const loadCategory = async (id) => {
        const [rows] = await pool.execute('SELECT * FROM categories WHERE id = ?', [Number(id) || 0]);
        if (rows.length === 0) throw new HttpError(404, 'Categoria não encontrada.');
        return rows[0];
    };

    router.put('/categories/:id', route(async (req, res) => {
        access.assertAdmin(req.user);
        const row = await loadCategory(req.params.id);
        const name = text(req.body.name, 100) || row.name;
        // A importação de balancete e a DRE reconhecem estas categorias pelo nome.
        if (/\(Balancete\)$/.test(row.name) && name !== row.name) throw new HttpError(409, 'Esta categoria é usada pela importação de balancete; o nome não pode mudar.');
        const line = req.body.dre_line === undefined ? row.dre_line : lineFrom(row.type, req.body.dre_line);
        if (/\(Balancete\)$/.test(row.name) && line !== row.dre_line) throw new HttpError(409, 'Esta categoria é da importação de balancete e já tem lugar certo no resultado.');
        await saveCategory([name, line, row.id], 'UPDATE categories SET name = ?, dre_line = ? WHERE id = ?');
        await logAction(req.user, 'CATEGORIA_ALTERADA', name === row.name ? `Categoria ${name}: agora aparece em "${lineOf(row.type, line)?.label ?? 'sem linha'}".` : `Categoria ${row.name} passou a se chamar ${name}.`);
        res.json({ success: true });
    }));

    router.delete('/categories/:id', route(async (req, res) => {
        access.assertAdmin(req.user);
        const row = await loadCategory(req.params.id);
        const [[{ total }]] = await pool.execute('SELECT COUNT(*) AS total FROM entry_details WHERE category_id = ?', [row.id]);
        if (total > 0) throw new HttpError(409, `${row.name} é usada em ${total} lançamento(s).`);
        const [[{ contas }]] = await pool.execute('SELECT (SELECT COUNT(*) FROM bills WHERE category_id = ?) + (SELECT COUNT(*) FROM bill_series WHERE category_id = ?) AS contas', [row.id, row.id]);
        if (Number(contas) > 0) throw new HttpError(409, `${row.name} é usada em contas do Caixa.`);
        await pool.execute('DELETE FROM categories WHERE id = ?', [row.id]);
        await logAction(req.user, 'CATEGORIA_EXCLUIDA', `Categoria ${row.name} excluída.`);
        res.json({ success: true });
    }));

    // ------------------------------------------------------------------ histórico de ações
    router.get('/audit-logs', route(async (req, res) => {
        const where = [];
        const values = [];
        const day = /^\d{4}-\d{2}-\d{2}$/;
        // O escritório vê o que aconteceu nele e nas empresas dele. O que cada um faz numa empresa particular fica só para a pessoa.
        if (isStaff(req.user)) {
            where.push('(office_id = ? OR (office_id IS NULL AND user_id = ?))');
            values.push(req.user.office_id, req.user.id);
        } else if (!isAdmin(req.user)) { where.push('user_id = ?'); values.push(req.user.id); }
        if (day.test(req.query.from)) { where.push('timestamp >= ?'); values.push(`${req.query.from} 00:00:00`); }
        if (day.test(req.query.to)) { where.push('timestamp <= ?'); values.push(`${req.query.to} 23:59:59`); }
        if (text(req.query.q)) { where.push('(details LIKE ? OR user_name LIKE ?)'); values.push(`%${text(req.query.q, 80)}%`, `%${text(req.query.q, 80)}%`); }
        const [rows] = await pool.query(
            `SELECT id, user_name, action, details, timestamp FROM audit_logs ${where.length ? `WHERE ${where.join(' AND ')}` : ''} ORDER BY timestamp DESC, id DESC LIMIT 500`,
            values,
        );
        res.json(rows);
    }));

    return router;
};
