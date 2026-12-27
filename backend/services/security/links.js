'use strict';

/**
 * Link de uso único para a pessoa criar ou trocar a própria senha. Quem convida
 * nunca vê a senha, e o banco guarda só o resumo do código: ler o banco não dá
 * acesso a ninguém. Não depende de e-mail: quem gera copia e manda por onde quiser.
 */

const crypto = require('crypto');
const { HttpError } = require('../../lib/http');
const passwords = require('./passwords');

const VALID_HOURS = Object.freeze({ CONVITE: 24 * 7, SENHA: 24 });
const digest = (token) => crypto.createHash('sha256').update(String(token ?? '')).digest('hex');
/** Uma mensagem só para link errado, usado ou vencido: não ajuda quem está tentando adivinhar. */
const gone = () => new HttpError(410, 'Este link não vale mais. Peça um novo a quem te deu o acesso.');

function createLinks(pool) {
    /** Anula os links da pessoa. Chamar ANTES de trocar a senha ou desativar: um link antigo não pode desfazer a troca. */
    const revoke = (userId, conn = pool) => conn.execute('DELETE FROM access_links WHERE user_id = ?', [userId]);

    /** Um link novo anula os anteriores da mesma pessoa. */
    async function create(userId, purpose, createdBy, conn = pool) {
        const token = crypto.randomBytes(32).toString('base64url');
        await revoke(userId, conn);
        await conn.execute(
            'INSERT INTO access_links (user_id, token_hash, purpose, expires_at, created_by) VALUES (?, ?, ?, NOW() + INTERVAL ? HOUR, ?)',
            [userId, digest(token), purpose, VALID_HOURS[purpose], createdBy],
        );
        return { token, purpose, valid_hours: VALID_HOURS[purpose] };
    }

    const find = async (token, conn, lock = '') => {
        const [rows] = await conn.execute(
            `SELECT l.id AS link_id, l.purpose, u.* FROM access_links l JOIN users u ON u.id = l.user_id
             WHERE l.token_hash = ? AND l.used_at IS NULL AND l.expires_at > NOW()${lock}`,
            [digest(token)],
        );
        if (rows.length === 0 || Number(rows[0].is_active) === 0) throw gone();
        return rows[0];
    };

    const read = (token) => find(token, pool);

    /** Troca a senha e gasta o link, tudo ou nada: dois envios juntos não valem dois. */
    async function use(token, password) {
        passwords.assertStrong(password);
        const hash = await passwords.hash(password);
        const conn = await pool.getConnection();
        try {
            await conn.beginTransaction();
            const row = await find(token, conn, ' FOR UPDATE');
            await conn.execute('UPDATE users SET password_hash = ? WHERE id = ?', [hash, row.id]);
            await conn.execute('UPDATE access_links SET used_at = NOW() WHERE id = ?', [row.link_id]);
            await conn.commit();
            return { ...row, password_hash: hash };
        } catch (error) {
            await conn.rollback();
            throw error;
        } finally {
            conn.release();
        }
    }

    /** Senha que ninguém conhece, para quem ainda vai criar a sua pelo link. */
    const unusablePassword = () => passwords.hash(crypto.randomBytes(32).toString('base64url'));

    return { create, read, use, revoke, unusablePassword };
}

module.exports = { createLinks };
