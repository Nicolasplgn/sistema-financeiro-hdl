'use strict';

/**
 * Estrutura do banco. Só ACRESCENTA tabelas e colunas que faltam: nada é
 * apagado, então bancos em uso continuam com os dados que tinham.
 */

const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const { ensurePricingSchema } = require('./pricing/schema');
const passwords = require('./security/passwords');
const { DEFAULT_CATEGORIES } = require('./finance/lines');

const TABLES = [
    `CREATE TABLE IF NOT EXISTS audit_logs (
        id INT AUTO_INCREMENT PRIMARY KEY,
        user_id INT,
        user_name VARCHAR(100),
        action VARCHAR(50),
        details TEXT,
        timestamp TIMESTAMP DEFAULT CURRENT_TIMESTAMP
    )`,
    `CREATE TABLE IF NOT EXISTS users (
        id INT AUTO_INCREMENT PRIMARY KEY,
        full_name VARCHAR(255),
        email VARCHAR(255) UNIQUE,
        password_hash VARCHAR(255),
        role ENUM('SUPER_ADMIN','ADMIN','MANAGER','CLIENT') DEFAULT 'CLIENT',
        company_id INT,
        max_companies INT DEFAULT 1,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
    )`,
    `CREATE TABLE IF NOT EXISTS companies (
        id INT AUTO_INCREMENT PRIMARY KEY,
        name VARCHAR(150) NOT NULL,
        trade_name VARCHAR(150),
        tax_id VARCHAR(30),
        tax_regime VARCHAR(50),
        group_id INT,
        owner_id INT,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
    )`,
    `CREATE TABLE IF NOT EXISTS monthly_entries (
        id INT AUTO_INCREMENT PRIMARY KEY,
        company_id BIGINT UNSIGNED,
        period_start DATE,
        period_end DATE,
        revenue_resale DECIMAL(15,2),
        revenue_product DECIMAL(15,2),
        revenue_service DECIMAL(15,2),
        revenue_rent DECIMAL(15,2),
        revenue_other DECIMAL(15,2),
        tax_icms DECIMAL(15,2),
        tax_difal DECIMAL(15,2),
        tax_iss DECIMAL(15,2),
        tax_pis DECIMAL(15,2),
        tax_cofins DECIMAL(15,2),
        tax_csll DECIMAL(15,2),
        tax_irpj DECIMAL(15,2),
        tax_additional_irpj DECIMAL(15,2),
        tax_fust DECIMAL(15,2),
        tax_funtell DECIMAL(15,2),
        purchases_total DECIMAL(15,2),
        expenses_total DECIMAL(15,2),
        notes TEXT,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
    )`,
    `CREATE TABLE IF NOT EXISTS entry_details (
        id INT AUTO_INCREMENT PRIMARY KEY,
        entry_id INT,
        partner_id INT,
        category_id INT,
        type ENUM('REVENUE','EXPENSE'),
        amount DECIMAL(15,2),
        description VARCHAR(255)
    )`,
    `CREATE TABLE IF NOT EXISTS company_groups (
        id INT AUTO_INCREMENT PRIMARY KEY,
        name VARCHAR(150),
        description TEXT
    )`,
    `CREATE TABLE IF NOT EXISTS partners (
        id INT AUTO_INCREMENT PRIMARY KEY,
        company_id BIGINT UNSIGNED,
        name VARCHAR(150),
        tax_id VARCHAR(30),
        type ENUM('CLIENT','SUPPLIER','BOTH'),
        phone VARCHAR(50),
        email VARCHAR(150)
    )`,
    `CREATE TABLE IF NOT EXISTS categories (
        id INT AUTO_INCREMENT PRIMARY KEY,
        name VARCHAR(150),
        type ENUM('REVENUE','EXPENSE')
    )`,
    `CREATE TABLE IF NOT EXISTS budget_goals (
        id INT AUTO_INCREMENT PRIMARY KEY,
        company_id BIGINT UNSIGNED,
        year INT,
        planned_amount DECIMAL(15,2),
        UNIQUE KEY unique_goal (company_id, year)
    )`,
    // Avisos da tela Início que alguém marcou como "já conferi".
    `CREATE TABLE IF NOT EXISTS dismissed_notices (
        company_id BIGINT UNSIGNED NOT NULL,
        notice_id VARCHAR(80) NOT NULL,
        user_id BIGINT UNSIGNED,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        PRIMARY KEY (company_id, notice_id)
    )`,
    // ---- Caixa. Sem chaves estrangeiras: os bancos antigos têm ids BIGINT e os novos, INT.
    // Quem confere os vínculos é o código (routes/cash.js e routes/registry.js).
    `CREATE TABLE IF NOT EXISTS bank_accounts (
        id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
        company_id BIGINT UNSIGNED NOT NULL,
        name VARCHAR(80) NOT NULL,
        opening_balance DECIMAL(15,2) NOT NULL DEFAULT 0.00,
        opening_date DATE NOT NULL,
        is_active TINYINT(1) NOT NULL DEFAULT 1,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        KEY idx_bank_company (company_id)
    )`,
    // Modelo das contas que se repetem. INSTALLMENTS nasce com todas as parcelas; MONTHLY gera um ano à frente.
    `CREATE TABLE IF NOT EXISTS bill_series (
        id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
        company_id BIGINT UNSIGNED NOT NULL,
        kind ENUM('INSTALLMENTS','MONTHLY') NOT NULL,
        type ENUM('REVENUE','EXPENSE') NOT NULL,
        description VARCHAR(160) NOT NULL,
        category_id BIGINT UNSIGNED NULL,
        partner_id BIGINT UNSIGNED NULL,
        bank_account_id BIGINT UNSIGNED NULL,
        amount DECIMAL(15,2) NOT NULL,
        due_day TINYINT UNSIGNED NOT NULL,
        competence_offset SMALLINT NOT NULL DEFAULT 0,
        first_month DATE NOT NULL,
        last_month DATE NULL,
        generated_until DATE NULL,
        origin VARCHAR(40) NULL,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        KEY idx_series_company (company_id)
    )`,
    `CREATE TABLE IF NOT EXISTS bills (
        id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
        company_id BIGINT UNSIGNED NOT NULL,
        type ENUM('REVENUE','EXPENSE') NOT NULL,
        description VARCHAR(160) NOT NULL,
        category_id BIGINT UNSIGNED NULL,
        partner_id BIGINT UNSIGNED NULL,
        bank_account_id BIGINT UNSIGNED NULL,
        due_date DATE NOT NULL,
        competence DATE NOT NULL,
        amount DECIMAL(15,2) NOT NULL,
        paid_date DATE NULL,
        paid_amount DECIMAL(15,2) NULL,
        series_id BIGINT UNSIGNED NULL,
        installment INT NULL,
        installments INT NULL,
        notes VARCHAR(500) NULL,
        created_by BIGINT UNSIGNED NULL,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        UNIQUE KEY uq_bill_occurrence (series_id, installment),
        KEY idx_bill_due (company_id, due_date),
        KEY idx_bill_month (company_id, competence),
        KEY idx_bill_paid (company_id, paid_date),
        KEY idx_bill_bank (bank_account_id, paid_date)
    )`,
    // Entre dois bancos da empresa. Com um lado vazio, é acerto de saldo.
    `CREATE TABLE IF NOT EXISTS bank_transfers (
        id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
        company_id BIGINT UNSIGNED NOT NULL,
        from_account_id BIGINT UNSIGNED NULL,
        to_account_id BIGINT UNSIGNED NULL,
        amount DECIMAL(15,2) NOT NULL,
        transfer_date DATE NOT NULL,
        description VARCHAR(160) NULL,
        created_by BIGINT UNSIGNED NULL,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        KEY idx_transfer_company (company_id, transfer_date)
    )`,
];

const COLUMNS = [
    ['monthly_entries', 'patrimonial_movements', 'DECIMAL(15,2) DEFAULT 0.00'],
    ['company_groups', 'owner_id', 'BIGINT UNSIGNED NULL'],
    ['users', 'is_active', 'TINYINT(1) NOT NULL DEFAULT 1'],
    ['users', 'max_companies', 'INT DEFAULT 1'],
    ['categories', 'dre_line', 'VARCHAR(40) NULL'],
    // Mês a partir do qual as contas do Caixa formam o resultado da empresa.
    ['companies', 'bills_from', 'DATE NULL'],
];

async function addMissingColumns(conn) {
    for (const [table, column, definition] of COLUMNS) {
        const [found] = await conn.execute(
            'SELECT 1 FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ? AND COLUMN_NAME = ?',
            [table, column],
        );
        if (found.length === 0) await conn.query(`ALTER TABLE ${table} ADD COLUMN ${column} ${definition}`);
    }
}

async function addUniqueKeys(conn) {
    const [found] = await conn.execute(
        "SELECT 1 FROM INFORMATION_SCHEMA.STATISTICS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'categories' AND INDEX_NAME = 'uq_category_name_type'",
    );
    if (found.length > 0) return;
    try {
        await conn.query('ALTER TABLE categories ADD UNIQUE KEY uq_category_name_type (name, type)');
    } catch (error) {
        // Banco antigo com categorias repetidas: segue sem a trava.
        console.warn('Categorias repetidas no banco; índice único não criado:', error.message);
    }
}

/** Uma vez só: quem renomear ou excluir uma categoria não a vê voltar ao religar o servidor. */
async function seedCategories(conn) {
    const [[{ total }]] = await conn.execute('SELECT COUNT(*) AS total FROM categories WHERE dre_line IS NOT NULL');
    if (total > 0) return;
    for (const [type, line, name] of DEFAULT_CATEGORIES) {
        const [r] = await conn.execute('UPDATE categories SET dre_line = ? WHERE name = ? AND type = ?', [line, name, type]);
        if (r.affectedRows === 0) await conn.execute('INSERT INTO categories (name, type, dre_line) VALUES (?, ?, ?)', [name, type, line]);
    }
}

const FIRST_ACCESS_FILE = path.join(__dirname, '..', '.primeiro-acesso.txt');

/**
 * Banco novo, sem ninguém cadastrado: cria o primeiro administrador. A senha
 * gerada vai para um arquivo, e não para o log, que costuma ser guardado e
 * lido por mais gente.
 */
async function seedFirstAdmin(conn, file = FIRST_ACCESS_FILE) {
    const [[{ total }]] = await conn.execute('SELECT COUNT(*) AS total FROM users');
    if (total > 0) return;
    const email = process.env.ADMIN_EMAIL || 'admin@razaoclara.local';
    const generated = !process.env.ADMIN_PASSWORD;
    const password = process.env.ADMIN_PASSWORD || crypto.randomBytes(9).toString('base64url');
    const hash = await passwords.hash(password);
    if (generated) {
        try {
            fs.writeFileSync(file, `E-mail: ${email}\nSenha: ${password}\n`, { mode: 0o600, flag: 'wx' });
        } catch (error) {
            if (error.code !== 'EEXIST') throw error;
            throw new Error(`O arquivo ${file} já existe, de outra instalação. Apague-o ou defina ADMIN_PASSWORD no .env e ligue de novo.`);
        }
    }
    try {
        await conn.execute(
            "INSERT INTO users (full_name, email, password_hash, role, is_active) VALUES ('Administrador', ?, ?, 'SUPER_ADMIN', 1)",
            [email, hash],
        );
    } catch (error) {
        if (generated) fs.rmSync(file, { force: true });
        throw error;
    }
    console.log(`Primeiro acesso: ${email}. ${generated ? `A senha está em ${file}; entre, troque a senha e apague o arquivo.` : 'A senha é a de ADMIN_PASSWORD; troque depois de entrar.'}`);
}

async function ensureSchema(pool) {
    const conn = await pool.getConnection();
    try {
        for (const sql of TABLES) await conn.query(sql);
        await ensurePricingSchema(conn);
        await addMissingColumns(conn);
        await addUniqueKeys(conn);
        await seedCategories(conn);
        const converted = await passwords.protectLegacy(conn);
        if (converted > 0) console.log(`Senhas protegidas: ${converted} (cada pessoa continua entrando com a mesma senha).`);
        await seedFirstAdmin(conn);
    } finally {
        conn.release();
    }
}

module.exports = { ensureSchema, seedFirstAdmin };
