'use strict';

/**
 * Login por token. A cada chamada o usuário é relido do banco: quem foi
 * desativado, mudou de papel ou trocou a senha perde o acesso na hora.
 */

const crypto = require('crypto');
const jwt = require('jsonwebtoken');

/** Impressão da senha atual: muda quando a senha muda e derruba logins antigos. */
const passwordMark = (user) => crypto.createHash('sha256').update(String(user.password_hash)).digest('hex').slice(0, 12);

/** O que a tela pode saber de um usuário (nunca a senha). */
const publicUser = (u) => ({
    id: u.id, full_name: u.full_name, email: u.email, role: u.role, company_id: u.company_id ?? null, office_id: u.office_id ?? null, max_companies: u.max_companies,
});

/** O acesso "Consulta" só lê. Exceções: trocar a própria senha, simular preço (não grava) e pedir um mês à contabilidade. */
const READ_ONLY_POSTS = new Set(['/api/auth/change-password', '/api/pricing/simulate', '/api/requests', '/api/requests/cancel']);
const blockReadOnly = (req, res, next) => {
    if (req.user.role === 'CLIENT' && req.method !== 'GET' && !READ_ONLY_POSTS.has(req.path)) {
        res.status(403).json({ error: 'Seu acesso é só de consulta. Peça a alteração ao administrador.' });
        return;
    }
    next();
};

function createAuth({ pool, secret }) {
    /** `admin`: a linha do administrador que está entrando na conta de `user`. */
    const sign = (user, { expiresIn = '24h', admin } = {}) => jwt.sign(
        { id: user.id, mark: passwordMark(user), ...(admin ? { admin: admin.id, adminMark: passwordMark(admin) } : {}) },
        secret,
        { expiresIn },
    );

    /** O escritório suspenso fecha a porta para a equipe e para os clientes dele. */
    const officeOpen = async (user) => {
        if (user.role === 'SUPER_ADMIN' || !(user.office_id || user.company_id)) return true;
        const [rows] = await pool.execute(
            user.office_id ? 'SELECT is_active FROM offices WHERE id = ?' : 'SELECT o.is_active FROM offices o JOIN companies c ON c.office_id = o.id WHERE c.id = ?',
            [user.office_id || user.company_id],
        );
        return rows.length === 0 ? !user.office_id : Number(rows[0].is_active) !== 0;
    };

    const loadActive = async (id, mark) => {
        const [rows] = await pool.execute('SELECT * FROM users WHERE id = ?', [id]);
        const user = rows[0];
        if (!user || Number(user.is_active) === 0 || mark !== passwordMark(user) || !await officeOpen(user)) throw new jwt.JsonWebTokenError('sessão encerrada');
        return user;
    };

    const authenticate = async (req, res, next) => {
        const token = (req.headers.authorization || '').split(' ')[1];
        if (!token) { res.status(401).json({ error: 'Entre para continuar.' }); return; }
        try {
            const payload = jwt.verify(token, secret);
            const user = await loadActive(payload.id, payload.mark);
            // Quem entrou na conta de outra pessoa só continua enquanto ainda for administrador.
            if (payload.admin && (await loadActive(payload.admin, payload.adminMark)).role !== 'SUPER_ADMIN') throw new jwt.JsonWebTokenError('sessão encerrada');
            req.user = { ...publicUser(user), impersonated_by: payload.admin ?? null };
            next();
        } catch (error) {
            if (error instanceof jwt.JsonWebTokenError) { res.status(401).json({ error: 'Sua sessão terminou. Entre de novo.' }); return; }
            console.error('[auth]', error);
            res.status(500).json({ error: 'Não foi possível conferir o acesso. O banco de dados está ligado?' });
        }
    };

    return { sign, authenticate, publicUser, officeOpen };
}

module.exports = { createAuth, publicUser, blockReadOnly };
