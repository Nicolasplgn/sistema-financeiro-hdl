'use strict';

/** Última planilha enviada de cada tipo. Falhar aqui não derruba o envio, que já foi gravado. */
function createUploads(pool) {
    const record = async (user, { company = null, kind, fileName, detail }) => {
        try {
            await pool.execute(
                'INSERT INTO upload_log (company_id, office_id, kind, file_name, detail, user_id, user_name) VALUES (?, ?, ?, ?, ?, ?, ?)',
                [company?.id ?? null, company?.office_id ?? user.office_id ?? null, kind, String(fileName ?? '').slice(0, 255), String(detail ?? '').slice(0, 255), user.id, String(user.full_name ?? '').slice(0, 150)],
            );
        } catch (error) { console.error('Envio não registrado:', error.message); }
    };
    return { record };
}

module.exports = { createUploads };
