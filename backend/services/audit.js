'use strict';

/** Histórico de ações. Uma falha aqui nunca derruba a ação da pessoa. */
module.exports = function createAudit(pool) {
    return async function logAction(user, action, details) {
        try {
            const suffix = user?.impersonated_by ? ` (feito pelo administrador ${user.impersonated_by} acessando esta conta)` : '';
            await pool.execute(
                'INSERT INTO audit_logs (user_id, user_name, action, details) VALUES (?, ?, ?, ?)',
                [user?.id ?? 0, String(user?.full_name || user?.email || 'Sistema').slice(0, 100), action, `${details}${suffix}`],
            );
        } catch (error) {
            console.error('Erro ao salvar o histórico:', error.message);
        }
    };
};
