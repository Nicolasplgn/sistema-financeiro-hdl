'use strict';

/**
 * Para quem esqueceu a senha: cadastra uma nova direto no banco.
 *
 *   node backend/trocarSenha.js            (o único administrador)
 *   node backend/trocarSenha.js e@mail     (qualquer pessoa)
 *
 * A senha é digitada no terminal, sem aparecer. Quem estava com a conta aberta
 * precisa entrar de novo.
 */

const path = require('path');
const readline = require('readline');
const { Writable } = require('stream');
require('dotenv').config({ path: path.join(__dirname, '.env'), quiet: true });
const { createPool } = require('./server');
const passwords = require('./services/security/passwords');
const createAudit = require('./services/audit');
const { createLinks } = require('./services/security/links');

async function findUser(pool, email) {
    const [rows] = email
        ? await pool.execute('SELECT id, full_name, email, is_active FROM users WHERE email = ?', [email])
        : await pool.execute("SELECT id, full_name, email, is_active FROM users WHERE role = 'SUPER_ADMIN'");
    if (rows.length === 1) return rows[0];
    if (rows.length === 0) throw new Error(email ? `Não há usuário com o e-mail ${email}.` : 'Não há administrador cadastrado.');
    throw new Error(`Há mais de um administrador. Informe o e-mail: ${rows.map((u) => u.email).join(', ')}`);
}

async function askNewPassword() {
    // A saída muda evita que o terminal repita o que é digitado.
    const mute = new Writable({ write: (chunk, encoding, done) => done() });
    const rl = readline.createInterface({ input: process.stdin, output: mute, terminal: Boolean(process.stdin.isTTY) });
    const lines = rl[Symbol.asyncIterator]();
    const ask = async (label) => {
        process.stdout.write(label);
        const { value, done } = await lines.next();
        process.stdout.write('\n');
        if (done) throw new Error('Cancelado. A senha não mudou.');
        return value;
    };
    try {
        for (;;) {
            const first = await ask('Senha nova (não aparece enquanto você digita): ');
            try { passwords.assertStrong(first); } catch (error) { console.log(error.message); continue; }
            if (await ask('Digite de novo: ') === first) return first;
            console.log('As duas não são iguais. Tente outra vez.');
        }
    } finally {
        rl.close();
    }
}

async function main() {
    const pool = createPool();
    try {
        const user = await findUser(pool, process.argv[2]?.trim().toLowerCase());
        console.log(`Trocar a senha de ${user.full_name} (${user.email}). Para desistir, Ctrl+C.`);
        const hash = await passwords.hash(await askNewPassword());
        await createLinks(pool).revoke(user.id);
        await pool.execute('UPDATE users SET password_hash = ? WHERE id = ?', [hash, user.id]);
        await createAudit(pool)(user, 'SENHA_ALTERADA', 'Senha trocada pelo terminal do servidor.');
        console.log(`Pronto. Entre com ${user.email} e a senha nova.`);
        if (Number(user.is_active) === 0) console.log('Atenção: este acesso está desativado e continua assim.');
    } finally {
        await pool.end();
    }
}

main().catch((error) => { console.error(error.message); process.exitCode = 1; });
