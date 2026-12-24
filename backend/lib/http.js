'use strict';

/** Erro com status HTTP: a mensagem chega à tela como está. */
class HttpError extends Error {
    constructor(status, message) { super(message); this.status = status; }
}

/**
 * Envolve um handler: erros viram JSON. Erros previstos (HttpError) mostram a
 * própria mensagem; os demais ficam no log e a tela recebe um texto neutro.
 */
const route = (handler) => async (req, res) => {
    try {
        await handler(req, res);
    } catch (error) {
        if (res.headersSent) { console.error(error); return; }
        if (error.status) { res.status(error.status).json({ error: error.message, ...(error.code ? { code: error.code } : {}) }); return; }
        console.error(`[${req.method} ${req.originalUrl}]`, error);
        res.status(500).json({ error: 'O servidor não conseguiu concluir a operação. Tente de novo; se repetir, veja o log do backend.' });
    }
};

const num = (v) => {
    const n = typeof v === 'number' ? v : parseFloat(v);
    return Number.isFinite(n) ? n : 0;
};

/** Texto limpo e limitado; vazio vira ''. */
const text = (v, max = 255) => (v === undefined || v === null ? '' : String(v).trim().slice(0, max));

/** '' ou inválido vira null (chaves estrangeiras opcionais). */
const idOrNull = (v) => {
    const n = Number(v);
    return Number.isInteger(n) && n > 0 ? n : null;
};

const MONTH = /^\d{4}-(0[1-9]|1[0-2])$/;
/** "2026-03" ou "2026-03-01" → "2026-03"; qualquer outra coisa é erro 400. */
const monthKey = (v, label = 'mês') => {
    const key = String(v ?? '').slice(0, 7);
    if (!MONTH.test(key)) throw new HttpError(400, `Informe o ${label} no formato AAAA-MM.`);
    return key;
};

module.exports = { HttpError, route, num, text, idOrNull, monthKey };
