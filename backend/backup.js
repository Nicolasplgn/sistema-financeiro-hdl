'use strict';

/**
 * Cópia de segurança do banco.
 *
 *   npm run backup                                   grava em backend/backups e guarda as 30 últimas
 *   npm run backup -- --pasta D:/copias              grava em outra pasta (de preferência, outro disco)
 *   npm run backup -- --restaurar ARQUIVO BANCO      abre uma cópia num banco NOVO, sem tocar no atual
 *
 * Usa o mysqldump, que vem com o MySQL. Se ele não estiver no PATH, aponte MYSQL_BIN no .env.
 */

const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
const { spawn } = require('child_process');
const { pipeline } = require('stream/promises');
const mysql = require('mysql2/promise');
require('dotenv').config({ path: path.join(__dirname, '.env'), quiet: true });

const KEEP = 30;
const NAME = /^razao-clara-\d{4}-\d{2}-\d{2}-\d{6}\.sql\.gz$/;
const db = { host: process.env.DB_HOST || 'localhost', user: process.env.DB_USER || 'root', password: process.env.DB_PASSWORD || '', database: process.env.DB_NAME || 'financeiro' };

/** Programa do MySQL: MYSQL_BIN, depois os lugares comuns no Windows, depois o PATH. */
const program = (name) => {
    const exe = process.platform === 'win32' ? `${name}.exe` : name;
    const found = [process.env.MYSQL_BIN, 'C:/xampp/mysql/bin'].filter(Boolean).map((dir) => path.join(dir, exe)).find((p) => fs.existsSync(p));
    return found ?? exe;
};

/** Roda o programa com a senha fora da linha de comando, onde outros usuários do computador a veriam. */
const run = (name, args, stdio) => {
    const child = spawn(program(name), [`--host=${db.host}`, `--user=${db.user}`, '--default-character-set=utf8mb4', ...args], { stdio, env: { ...process.env, MYSQL_PWD: db.password } });
    let message = '';
    child.stderr.on('data', (d) => { message += d; });
    const done = new Promise((resolve, reject) => {
        child.on('error', (e) => reject(e.code === 'ENOENT' ? new Error(`Não achei o ${name}. Coloque no backend/.env: MYSQL_BIN=pasta onde ele está.`) : e));
        child.on('close', (code) => (code === 0 ? resolve() : reject(new Error(message.trim() || `${name} parou com código ${code}.`))));
    });
    return { child, done };
};

async function backup(folder) {
    fs.mkdirSync(folder, { recursive: true });
    const now = new Date();
    const two = (n) => String(n).padStart(2, '0');
    const file = path.join(folder, `razao-clara-${now.getFullYear()}-${two(now.getMonth() + 1)}-${two(now.getDate())}-${two(now.getHours())}${two(now.getMinutes())}${two(now.getSeconds())}.sql.gz`);
    const partial = `${file}.parcial`;
    try {
        const { child, done } = run('mysqldump', ['--single-transaction', '--quick', '--hex-blob', '--triggers', db.database], ['ignore', 'pipe', 'pipe']);
        // O fim do arquivo diz se a cópia foi até o final.
        let tail = '';
        child.stdout.on('data', (d) => { tail = (tail + d.toString('latin1')).slice(-200); });
        await Promise.all([pipeline(child.stdout, zlib.createGzip(), fs.createWriteStream(partial, { mode: 0o600 })), done]);
        if (!tail.includes('Dump completed')) throw new Error('A cópia terminou antes da hora.');
        fs.renameSync(partial, file);
    } catch (e) { fs.rmSync(partial, { force: true }); throw e; }
    // Só apaga cópias com o nome que este comando dá; qualquer outro arquivo da pasta fica.
    const old = fs.readdirSync(folder).filter((f) => NAME.test(f)).sort().slice(0, -KEEP);
    old.forEach((f) => fs.unlinkSync(path.join(folder, f)));
    console.log(`Cópia de ${db.database} gravada em ${file} (${Math.max(1, Math.round(fs.statSync(file).size / 1024)).toLocaleString('pt-BR')} KB).${old.length > 0 ? ` ${old.length} cópia(s) antiga(s) apagada(s).` : ''}`);
}

async function restore(file, target) {
    if (!file || !fs.existsSync(file)) throw new Error('Diga qual arquivo restaurar: npm run backup -- --restaurar ARQUIVO BANCO');
    if (!/^[A-Za-z0-9_]{1,60}$/.test(target ?? '')) throw new Error('Diga o nome do banco novo, só com letras, números e _.');
    const conn = await mysql.createConnection({ host: db.host, user: db.user, password: db.password });
    try {
        const [found] = await conn.query('SELECT 1 FROM information_schema.schemata WHERE schema_name = ?', [target]);
        if (found.length > 0) throw new Error(`O banco ${target} já existe. Escolha um nome novo: a cópia nunca é aberta por cima de outro.`);
        await conn.query(`CREATE DATABASE \`${target}\` CHARACTER SET utf8mb4`);
        const { child, done } = run('mysql', [target], ['pipe', 'ignore', 'pipe']);
        await Promise.all([pipeline(fs.createReadStream(file), zlib.createGunzip(), child.stdin), done]);
        const [[{ total }]] = await conn.query('SELECT COUNT(*) AS total FROM information_schema.tables WHERE table_schema = ?', [target]);
        console.log(`Cópia aberta em ${target}, com ${total} tabelas. Para o sistema usar este banco, troque DB_NAME no backend/.env e ligue o servidor de novo.`);
    } finally { await conn.end(); }
}

const args = process.argv.slice(2);
const at = (flag) => args.indexOf(flag);
const task = at('--restaurar') >= 0
    ? restore(args[at('--restaurar') + 1], args[at('--restaurar') + 2])
    : backup(at('--pasta') >= 0 && args[at('--pasta') + 1] ? path.resolve(args[at('--pasta') + 1]) : path.join(__dirname, 'backups'));
task.catch((e) => { console.error(`Não deu certo: ${e.message}`); process.exitCode = 1; });
