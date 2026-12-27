'use strict';

require('dotenv').config({ quiet: true });

const fs = require('fs');
const path = require('path');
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
const createImportsRouter = require('./routes/imports');
const createOfficeRouter = require('./routes/office');
const createRequestsRouter = require('./routes/requests');
const createSheetsRouter = require('./routes/sheets');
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

/**
 * A tela pronta (npm run build), servida pelo mesmo endereço do servidor.
 * Qualquer endereço que não seja da API nem um arquivo abre a tela, que cuida das rotas.
 */
function serveUi(app, folder) {
    app.use((req, res, next) => {
        res.set({ 'X-Content-Type-Options': 'nosniff', 'X-Frame-Options': 'DENY', 'Referrer-Policy': 'no-referrer' });
        next();
    });
    // Os arquivos de assets têm o conteúdo no nome: podem ficar guardados no navegador.
    app.use('/assets', express.static(path.join(folder, 'assets'), { immutable: true, maxAge: '1y' }), (req, res) => res.status(404).end());
    app.use(express.static(folder, { index: false }));
    app.use((req, res, next) => {
        if (!['GET', 'HEAD'].includes(req.method) || req.path === '/api' || req.path.startsWith('/api/')) { next(); return; }
        res.set('Cache-Control', 'no-cache').sendFile('index.html', { root: folder });
    });
}

function createApp({ pool, secret, uiFolder = null, trustProxy = 0 }) {
    const app = express();
    // Atrás de um servidor web, o endereço de quem acessa vem no cabeçalho. Só com o
    // número certo de servidores no caminho: confiar sem ter um deixaria burlar a trava do login.
    if (trustProxy > 0) app.set('trust proxy', trustProxy);
    const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 20 * 1024 * 1024 } });
    const auth = createAuth({ pool, secret });
    const access = createAccess(pool);
    const deps = { pool, upload, auth, access, logAction: createAudit(pool) };
    /** As telas de um extra conferem, além do acesso à empresa, se ele está ligado nela. */
    const extra = (name) => ({ ...deps, access: access.withExtra(name) });

    app.disable('x-powered-by');
    // O login vai no cabeçalho (não em cookie), então outra página não consegue usá-lo.
    app.use(cors({ origin: '*' }));
    if (uiFolder) serveUi(app, uiFolder);
    app.use(express.json({ limit: '10mb' }));

    app.get('/api/status', (req, res) => res.json({ ok: true }));
    app.use('/api', createPublicAuthRouter(deps));
    // Daqui para baixo, só com login; cada rota ainda confere o acesso à empresa.
    app.use(auth.authenticate);
    app.use(blockReadOnly);
    app.use('/api', createAuthRouter(deps));
    app.use('/api', createRegistryRouter(deps));
    app.use('/api', createOfficeRouter(deps));
    app.use('/api', createRequestsRouter(deps));
    app.use('/api', createEntriesRouter(deps));
    app.use('/api', createImportsRouter(deps));
    app.use('/api', createSheetsRouter(deps));
    app.use('/api', createFinanceRouter(deps));
    app.use('/api', createBillsRouter(extra('caixa')));
    app.use('/api', createCashRouter(extra('caixa')));
    app.use('/api', createReportsRouter(deps));
    app.use('/api', createPricingRouter(extra('precos')));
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
    const uiFolder = process.env.SERVE_UI === '1' ? path.join(__dirname, '..', 'frontend', 'dist') : null;
    if (uiFolder && !fs.existsSync(path.join(uiFolder, 'index.html'))) {
        console.error('SERVE_UI=1, mas a tela não foi gerada. Rode o build do frontend, como está no README.');
        process.exit(1);
    }
    // No Express 5, a falha ao abrir a porta chega por aqui também: sem conferir, diria "pronto" sem estar.
    createApp({ pool, secret: loadJwtSecret(), uiFolder, trustProxy: Number(process.env.TRUST_PROXY) || 0 }).listen(PORT, '0.0.0.0', (error) => {
        if (!error) { console.log(`Razão Clara: servidor pronto na porta ${PORT}.`); return; }
        console.error(error.code === 'EADDRINUSE' ? `A porta ${PORT} já está em uso: o Razão Clara (ou outro programa) já está ligado nela.` : `Não foi possível ligar o servidor: ${error.message}`);
        process.exit(1);
    });
}

if (require.main === module) start();

module.exports = { createApp, createPool };
