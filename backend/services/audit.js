'use strict';

/**
 * Histórico de ações. Uma falha aqui nunca derruba a ação da pessoa.
 *
 * Cada registro guarda o escritório DONO DO ASSUNTO, na hora em que aconteceu:
 * `companyId` quando a ação foi numa empresa, `officeId` quando foi no próprio
 * escritório. Não é o escritório de quem agiu: um cliente ou alguém da equipe pode
 * ter empresas fora dele. Sem nenhum dos dois, só quem agiu (e o administrador do
 * sistema) vê o registro; esquecer de informar esconde, nunca mostra a mais.
 */
module.exports = function createAudit(pool) {
    return async function logAction(user, action, details, { companyId = null, officeId = null } = {}) {
        try {
            const suffix = user?.impersonated_by ? ` (feito pelo administrador ${user.impersonated_by} acessando esta conta)` : '';
            await pool.execute(
                `INSERT INTO audit_logs (user_id, user_name, action, details, office_id)
                 VALUES (?, ?, ?, ?, COALESCE(?, (SELECT office_id FROM companies WHERE id = ?)))`,
                [user?.id ?? 0, String(user?.full_name || user?.email || 'Sistema').slice(0, 100), action, `${details}${suffix}`, officeId, companyId],
            );
        } catch (error) {
            console.error('Erro ao salvar o histórico:', error.message);
        }
    };
};
