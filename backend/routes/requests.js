'use strict';

/** "Pedir à contabilidade": o cliente pede um mês que falta, e o escritório vê na lista. Fecha sozinho quando o mês chega. */

const express = require('express');
const { HttpError, route, text, monthKey } = require('../lib/http');
const { monthLabel } = require('../services/finance/books');
const { todayKey } = require('../lib/dates');

module.exports = function createRequestsRouter({ pool, access, logAction }) {
    const router = express.Router();

    /** Só existe pedido quando há um escritório do outro lado. */
    const withOffice = async (user, id) => {
        const company = await access.assertCompany(user, id);
        if (!company.office_id) throw new HttpError(409, 'Esta empresa não está ligada a um escritório de contabilidade.');
        return company;
    };

    router.get('/requests', route(async (req, res) => {
        const company = await access.assertCompany(req.user, req.query.companyId);
        const [rows] = await pool.execute('SELECT month, note, requested_name, created_at FROM month_requests WHERE company_id = ? AND open_month IS NOT NULL ORDER BY month', [company.id]);
        res.json(rows.map((r) => ({ mes: String(r.month).slice(0, 7), nota: r.note, por: r.requested_name, desde: r.created_at })));
    }));

    router.post('/requests', route(async (req, res) => {
        const company = await withOffice(req.user, req.body.companyId);
        const month = monthKey(req.body.month);
        if (month > todayKey().slice(0, 7)) throw new HttpError(400, 'Este mês ainda não começou.');
        const [ready] = await pool.execute('SELECT id FROM monthly_entries WHERE company_id = ? AND period_start = ?', [company.id, `${month}-01`]);
        if (ready.length > 0) throw new HttpError(409, `${monthLabel(month)} já está pronto. Atualize a página.`);
        // Pedir de novo o mesmo mês não cria outro: só troca o recado, se vier um.
        const note = text(req.body.note, 300) || null;
        await pool.execute(
            `INSERT INTO month_requests (company_id, month, open_month, note, requested_by, requested_name) VALUES (?, ?, ?, ?, ?, ?)
             ON DUPLICATE KEY UPDATE note = COALESCE(VALUES(note), note)`,
            [company.id, `${month}-01`, `${month}-01`, note, req.user.id, text(req.user.full_name, 150)],
        );
        await logAction(req.user, 'MES_PEDIDO', `${monthLabel(month)} de ${company.name} pedido à contabilidade.`, { companyId: company.id });
        res.json({ success: true, mes: month });
    }));

    router.post('/requests/cancel', route(async (req, res) => {
        const company = await withOffice(req.user, req.body.companyId);
        const month = monthKey(req.body.month);
        const [r] = await pool.execute("UPDATE month_requests SET open_month = NULL, closed_at = NOW(), outcome = 'CANCELADO' WHERE company_id = ? AND open_month = ?", [company.id, `${month}-01`]);
        if (r.affectedRows > 0) await logAction(req.user, 'PEDIDO_CANCELADO', `Pedido de ${monthLabel(month)} de ${company.name} cancelado.`, { companyId: company.id });
        res.json({ success: true });
    }));

    return router;
};
