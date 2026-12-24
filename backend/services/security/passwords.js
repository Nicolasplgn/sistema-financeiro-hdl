'use strict';

/**
 * Senhas: guardadas só como hash bcrypt. Bancos antigos têm a senha em texto
 * puro na coluna password_hash; `protectLegacy` converte tudo na inicialização
 * e cada pessoa continua entrando com a mesma senha.
 */

const bcrypt = require('bcryptjs');
const { HttpError } = require('../../lib/http');

const ROUNDS = 10;
const HASHED = /^\$2[aby]\$\d{2}\$/;
const MIN_LENGTH = 8;

const isHashed = (stored) => HASHED.test(String(stored ?? ''));
const hash = (plain) => bcrypt.hash(String(plain), ROUNDS);

/** true só se a senha confere. Senha em texto puro nunca é aceita aqui. */
const verify = async (plain, stored) => {
    if (typeof plain !== 'string' || plain === '' || !isHashed(stored)) return false;
    return bcrypt.compare(plain, stored);
};

const assertStrong = (plain) => {
    if (typeof plain !== 'string' || plain.length < MIN_LENGTH) {
        throw new HttpError(400, `A senha precisa ter pelo menos ${MIN_LENGTH} caracteres.`);
    }
};

/** Converte em hash as senhas que ainda estão em texto puro. Devolve quantas. */
async function protectLegacy(conn) {
    const [rows] = await conn.execute('SELECT id, password_hash FROM users');
    let converted = 0;
    for (const u of rows) {
        if (!u.password_hash || isHashed(u.password_hash)) continue;
        // A condição pelo valor antigo evita pisar numa troca feita ao mesmo tempo.
        await conn.execute('UPDATE users SET password_hash = ? WHERE id = ? AND password_hash = ?', [await hash(u.password_hash), u.id, u.password_hash]);
        converted++;
    }
    return converted;
}

module.exports = { hash, verify, isHashed, assertStrong, protectLegacy, MIN_LENGTH };
