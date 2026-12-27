'use strict';

/**
 * Estrutura do banco. Só ACRESCENTA tabelas e colunas que faltam: nenhum dado
 * lançado é apagado, então bancos em uso continuam com o que tinham.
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
    // ---- Escritório de contabilidade: quem compra o sistema e dá acesso aos clientes dele.
    `CREATE TABLE IF NOT EXISTS offices (
        id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
        name VARCHAR(150) NOT NULL,
        tax_id VARCHAR(30) NULL,
        max_companies INT NOT NULL DEFAULT 10,
        extra_precos TINYINT(1) NOT NULL DEFAULT 1,
        extra_caixa TINYINT(1) NOT NULL DEFAULT 1,
        is_active TINYINT(1) NOT NULL DEFAULT 1,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
    )`,
    // "Pedir à contabilidade". `open_month` só existe enquanto o pedido está aberto: a chave impede dois iguais.
    `CREATE TABLE IF NOT EXISTS month_requests (
        id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
        company_id BIGINT UNSIGNED NOT NULL,
        month DATE NOT NULL,
        open_month DATE NULL,
        note VARCHAR(300) NULL,
        requested_by BIGINT UNSIGNED NULL,
        requested_name VARCHAR(150) NULL,
        outcome ENUM('ENTREGUE','CANCELADO') NULL,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        closed_at DATETIME NULL,
        UNIQUE KEY uq_open_request (company_id, open_month)
    )`,
    // Onde cada conta do balancete entra, como alguém já escolheu antes nesta empresa.
    `CREATE TABLE IF NOT EXISTS account_memory (
        company_id BIGINT UNSIGNED NOT NULL,
        account_key CHAR(40) NOT NULL,
        code VARCHAR(60) NULL,
        name VARCHAR(255) NOT NULL,
        line VARCHAR(40) NOT NULL,
        updated_by BIGINT UNSIGNED NULL,
        updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
        PRIMARY KEY (company_id, account_key)
    )`,
    // Balancetes lidos e ainda não gravados: dá para parar no meio e continuar depois.
    `CREATE TABLE IF NOT EXISTS import_drafts (
        id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
        office_id BIGINT UNSIGNED NULL,
        company_id BIGINT UNSIGNED NULL,
        company_sure TINYINT(1) NOT NULL DEFAULT 0,
        month DATE NULL,
        month_sure TINYINT(1) NOT NULL DEFAULT 0,
        file_name VARCHAR(255) NOT NULL,
        reading LONGTEXT NOT NULL,
        choices LONGTEXT NOT NULL,
        pending INT NOT NULL DEFAULT 0,
        version INT NOT NULL DEFAULT 1,
        created_by BIGINT UNSIGNED NOT NULL,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        KEY idx_draft_office (office_id),
        KEY idx_draft_company (company_id)
    )`,
    // Última planilha enviada de cada tipo, para a central de planilhas.
    `CREATE TABLE IF NOT EXISTS upload_log (
        id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
        company_id BIGINT UNSIGNED NULL,
        office_id BIGINT UNSIGNED NULL,
        kind VARCHAR(40) NOT NULL,
        file_name VARCHAR(255) NULL,
        detail VARCHAR(255) NULL,
        user_id BIGINT UNSIGNED NULL,
        user_name VARCHAR(150) NULL,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        KEY idx_upload_company (company_id, kind),
        KEY idx_upload_user (user_id, kind)
    )`,
    // Link de uso único para criar ou trocar a senha. Guarda só o resumo do código, nunca o código.
    `CREATE TABLE IF NOT EXISTS access_links (
        id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
        user_id BIGINT UNSIGNED NOT NULL,
        token_hash CHAR(64) NOT NULL,
        purpose ENUM('CONVITE','SENHA') NOT NULL,
        expires_at DATETIME NOT NULL,
        used_at DATETIME NULL,
        created_by BIGINT UNSIGNED NULL,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        UNIQUE KEY uq_link_token (token_hash),
        KEY idx_link_user (user_id)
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
    // Escritório: `users.office_id` só na equipe; o cliente chega ao escritório pela empresa dele.
    ['users', 'office_id', 'BIGINT UNSIGNED NULL'],
    ['companies', 'office_id', 'BIGINT UNSIGNED NULL'],
    ['company_groups', 'office_id', 'BIGINT UNSIGNED NULL'],
    ['audit_logs', 'office_id', 'BIGINT UNSIGNED NULL'],
    // Extras e o sistema contábil de onde vem o balancete.
    ['companies', 'extra_precos', 'TINYINT(1) NOT NULL DEFAULT 1'],
    ['companies', 'extra_caixa', 'TINYINT(1) NOT NULL DEFAULT 1'],
    ['companies', 'accounting_system', 'VARCHAR(40) NULL'],
];

/**
 * CNPJ de empresa e nome de grupo eram únicos no banco inteiro. Com vários
 * escritórios, isso impediria dois deles de atender a mesma empresa e contaria a
 * um o que o outro tem. Quem confere repetição agora é a rota, dentro do que a
 * pessoa vê.
 */
const SCOPED_IN_CODE = [['companies', 'tax_id'], ['company_groups', 'name']];

async function dropGlobalUniques(conn) {
    for (const [table, column] of SCOPED_IN_CODE) {
        const [keys] = await conn.execute(
            `SELECT INDEX_NAME AS name FROM INFORMATION_SCHEMA.STATISTICS
             WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ? AND NON_UNIQUE = 0
             GROUP BY INDEX_NAME HAVING COUNT(*) = 1 AND MAX(COLUMN_NAME) = ?`,
            [table, column],
        );
        for (const { name } of keys) await conn.query(`ALTER TABLE ${table} DROP INDEX \`${name}\`, ADD INDEX idx_${column} (${column})`);
    }
}

/** Leituras esquecidas e links vencidos não ficam para sempre no banco. */
async function cleanUp(conn) {
    await conn.query('DELETE FROM import_drafts WHERE created_at < NOW() - INTERVAL 60 DAY');
    await conn.query('DELETE FROM access_links WHERE expires_at < NOW() - INTERVAL 30 DAY');
}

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
        await dropGlobalUniques(conn);
        await cleanUp(conn);
        await seedCategories(conn);
        const converted = await passwords.protectLegacy(conn);
        if (converted > 0) console.log(`Senhas protegidas: ${converted} (cada pessoa continua entrando com a mesma senha).`);
        await seedFirstAdmin(conn);
    } finally {
        conn.release();
    }
}

module.exports = { ensureSchema, seedFirstAdmin };
