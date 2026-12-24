'use strict';

require('dotenv').config({ quiet: true });

const express = require('express');
const cors = require('cors');
const multer = require('multer');
const mysql = require('mysql2/promise');

const { createAuth, blockReadOnly } = require('./middleware/auth');
const { createAccess } = require('./services/security/access');
const { loadJwtSecret } = require('./services/security/jwtSecret');
const { ensureSchema } = require('./services/schema');
const createAudit = require('./services/audit');
const { createPublicAuthRouter, createAuthRouter } = require('./routes/auth');
const createRegistryRouter = require('./routes/registry');
const createEntriesRouter = require('./routes/entries');
const createFinanceRouter = require('./routes/finance');
const createBillsRouter = require('./routes/bills');
const createCashRouter = require('./routes/cash');
const createReportsRouter = require('./routes/reports');
const createPricingRouter = require('./routes/pricing');

const PORT = Number(process.env.PORT) || 4000;

function createPool() {
    return mysql.createPool({
        host: process.env.DB_HOST || 'localhost',
        user: process.env.DB_USER || 'root',
        password: process.env.DB_PASSWORD || '',
        database: process.env.DB_NAME || 'financeiro',
        dateStrings: true,
        supportBigNumbers: true,
        bigNumberStrings: false,
        waitForConnections: true,
        connectionLimit: 20,
    });
}

function createApp({ pool, secret }) {
    const app = express();
    const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 20 * 1024 * 1024 } });
    const auth = createAuth({ pool, secret });
    const deps = { pool, upload, auth, access: createAccess(pool), logAction: createAudit(pool) };

    app.disable('x-powered-by');
    // O login vai no cabeçalho (não em cookie), então outra página não consegue usá-lo.
    app.use(cors({ origin: '*' }));
    app.use(express.json({ limit: '10mb' }));

    app.get('/api/status', (req, res) => res.json({ ok: true }));
    app.use('/api', createPublicAuthRouter(deps));
    // Daqui para baixo, só com login; cada rota ainda confere o acesso à empresa.
    app.use(auth.authenticate);
    app.use(blockReadOnly);
    app.use('/api', createAuthRouter(deps));
    app.use('/api', createRegistryRouter(deps));
    app.use('/api', createEntriesRouter(deps));
    app.use('/api', createFinanceRouter(deps));
    app.use('/api', createBillsRouter(deps));
    app.use('/api', createCashRouter(deps));
    app.use('/api', createReportsRouter(deps));
    app.use('/api', createPricingRouter(deps));
    app.use('/api', (req, res) => res.status(404).json({ error: 'Endereço não encontrado no servidor.' }));

    // Arquivo grande demais ou JSON malformado.
    app.use((error, req, res, _next) => {
        if (error.code === 'LIMIT_FILE_SIZE') { res.status(413).json({ error: 'O arquivo passa de 20 MB.' }); return; }
        if (error.type === 'entity.parse.failed') { res.status(400).json({ error: 'Pedido inválido.' }); return; }
        console.error(error);
        res.status(500).json({ error: 'O servidor não conseguiu concluir a operação.' });
    });
    return app;
}

async function start() {
    const pool = createPool();
    try {
        await ensureSchema(pool);
    } catch (error) {
        console.error('Não foi possível preparar o banco de dados:', error.message);
        console.error('Confira se o MySQL está ligado e os dados de acesso em backend/.env.');
        process.exit(1);
    }
    // No Express 5, a falha ao abrir a porta chega por aqui também: sem conferir, diria "pronto" sem estar.
    createApp({ pool, secret: loadJwtSecret() }).listen(PORT, '0.0.0.0', (error) => {
        if (!error) { console.log(`Razão Clara: servidor pronto na porta ${PORT}.`); return; }
        console.error(error.code === 'EADDRINUSE' ? `A porta ${PORT} já está em uso: o Razão Clara (ou outro programa) já está ligado nela.` : `Não foi possível ligar o servidor: ${error.message}`);
        process.exit(1);
    });
}

if (require.main === module) start();

module.exports = { createApp, createPool };
