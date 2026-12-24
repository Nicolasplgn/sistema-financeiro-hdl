'use strict';

/** Cadastros: empresas, grupos, parceiros, categorias, histórico e consulta de CNPJ. */

const express = require('express');
const axios = require('axios');
const { HttpError, route, text, idOrNull } = require('../lib/http');
const { isAdmin } = require('../services/security/access');
const { LINES, lineOf } = require('../services/finance/lines');

const REGIMES = new Set(['SIMPLES', 'LUCRO_PRESUMIDO', 'LUCRO_REAL']);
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
        const cnpj = String(req.params.cnpj).replace(/\D/g, '');
        if (cnpj.length !== 14) throw new HttpError(400, 'O CNPJ precisa ter 14 números.');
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
    const loadGroup = async (user, id) => {
        const [rows] = await pool.execute('SELECT * FROM company_groups WHERE id = ?', [Number(id) || 0]);
        if (rows.length === 0 || !(isAdmin(user) || String(rows[0].owner_id) === String(user.id))) throw new HttpError(404, 'Grupo não encontrado.');
        return rows[0];
    };

    router.get('/groups', route(async (req, res) => {
        const [rows] = isAdmin(req.user)
            ? await pool.query('SELECT * FROM company_groups ORDER BY name')
            : await pool.query('SELECT * FROM company_groups WHERE owner_id = ? ORDER BY name', [req.user.id]);
        res.json(rows);
    }));

    router.post('/groups', route(async (req, res) => {
        const name = text(req.body.name, 120);
        if (!name) throw new HttpError(400, 'Informe o nome do grupo.');
        const [r] = await pool.execute(
            'INSERT INTO company_groups (name, description, owner_id) VALUES (?, ?, ?)',
            [name, text(req.body.description, 500) || null, req.user.id],
        ).catch(friendlyDuplicate('Já existe um grupo com este nome.'));
        await logAction(req.user, 'GRUPO_CRIADO', `Grupo ${name} criado.`);
        res.json({ id: r.insertId });
    }));

    router.delete('/groups/:id', route(async (req, res) => {
        const group = await loadGroup(req.user, req.params.id);
        await pool.execute('UPDATE companies SET group_id = NULL WHERE group_id = ?', [group.id]);
        await pool.execute('DELETE FROM company_groups WHERE id = ?', [group.id]);
        await logAction(req.user, 'GRUPO_EXCLUIDO', `Grupo ${group.name} excluído; as empresas continuam cadastradas.`);
        res.json({ success: true });
    }));

    // ------------------------------------------------------------------ empresas
    const companyValues = async (user, body, current = {}) => {
        const name = text(body.name, 150) || current.name;
        if (!name) throw new HttpError(400, 'Informe a razão social.');
        const regime = body.tax_regime ?? current.tax_regime ?? 'LUCRO_REAL';
        if (!REGIMES.has(regime)) throw new HttpError(400, 'Regime tributário inválido.');
        const groupId = body.group_id === undefined ? current.group_id ?? null : idOrNull(body.group_id);
        if (groupId && String(groupId) !== String(current.group_id)) await loadGroup(user, groupId);
        return [
            name,
            text(body.trade_name === undefined ? current.trade_name : body.trade_name, 150) || null,
            text(body.tax_id === undefined ? current.tax_id : body.tax_id, 30) || null,
            regime,
            groupId,
        ];
    };

    router.get('/companies', route(async (req, res) => res.json(await access.visibleCompanies(req.user))));

    router.post('/companies', route(async (req, res) => {
        if (!isAdmin(req.user)) {
            const [[{ total }]] = await pool.execute('SELECT COUNT(*) AS total FROM companies WHERE owner_id = ?', [req.user.id]);
            if (total >= Number(req.user.max_companies ?? 1)) throw new HttpError(403, `Seu acesso permite ${req.user.max_companies ?? 1} empresa(s). Fale com o administrador para aumentar.`);
        }
        const values = await companyValues(req.user, req.body);
        const [r] = await pool.execute(
            'INSERT INTO companies (name, trade_name, tax_id, tax_regime, group_id, owner_id) VALUES (?, ?, ?, ?, ?, ?)',
            [...values, req.user.id],
        ).catch(friendlyDuplicate('Já existe uma empresa com este CNPJ.'));
        await logAction(req.user, 'EMPRESA_CRIADA', `Empresa ${values[0]} criada.`);
        res.json({ id: r.insertId });
    }));

    router.put('/companies/:id', route(async (req, res) => {
        const company = await access.assertCompany(req.user, req.params.id);
        const values = await companyValues(req.user, req.body, company);
        await pool.execute('UPDATE companies SET name = ?, trade_name = ?, tax_id = ?, tax_regime = ?, group_id = ? WHERE id = ?', [...values, company.id])
            .catch(friendlyDuplicate('Já existe uma empresa com este CNPJ.'));
        await logAction(req.user, 'EMPRESA_ALTERADA', `Empresa ${values[0]} alterada.`);
        res.json({ success: true });
    }));

    router.delete('/companies/:id', route(async (req, res) => {
        const company = await access.assertCompany(req.user, req.params.id);
        if (!isAdmin(req.user) && String(company.owner_id) !== String(req.user.id)) throw new HttpError(403, 'Só o dono da empresa pode excluí-la.');
        // Exclusão definitiva: a tela manda o nome digitado e o servidor confere.
        if (text(req.body?.confirm, 150) !== company.name) throw new HttpError(400, 'Digite o nome da empresa exatamente como está para excluir.');
        const conn = await pool.getConnection();
        try {
            await conn.beginTransaction();
            await conn.execute('DELETE ed FROM entry_details ed JOIN monthly_entries me ON me.id = ed.entry_id WHERE me.company_id = ?', [company.id]);
            await conn.execute('DELETE pb FROM product_boms pb JOIN products p ON p.id = pb.product_id WHERE p.company_id = ?', [company.id]);
            await conn.execute('DELETE s FROM product_channel_settings s JOIN products p ON p.id = s.product_id WHERE p.company_id = ?', [company.id]);
            for (const table of ['monthly_entries', 'fixed_expenses', 'payroll_expenses', 'prolabore_expenses', 'sales_channels', 'materials', 'products', 'partners', 'budget_goals', 'pricing_settings', 'dismissed_notices', 'bills', 'bill_series', 'bank_transfers', 'bank_accounts']) {
                await conn.query(`DELETE FROM ${table} WHERE company_id = ?`, [company.id]);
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
        await logAction(req.user, 'EMPRESA_EXCLUIDA', `Empresa ${company.name} excluída com todos os dados.`);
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
        await logAction(req.user, 'PARCEIRO_CRIADO', `${values[0]} cadastrado em ${company.name}.`);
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
        await logAction(req.user, 'PARCEIRO_EXCLUIDO', `${row.name} excluído.`);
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
        if (!isAdmin(req.user)) { where.push('user_id = ?'); values.push(req.user.id); }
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
