'use strict';

/**
 * Lê o arquivo enviado numa thread separada, com limite de memória e de tempo.
 * Se o arquivo for malfeito de propósito, cai só a leitura dele: o sistema
 * continua respondendo para todo mundo.
 */

const path = require('path');
const { Worker } = require('worker_threads');
const { HttpError } = require('../../lib/http');

const TOO_HEAVY = 'Este arquivo é pesado demais para ler. Exporte só o relatório do mês e tente de novo.';

function run(job, file, name, { timeoutMs = 20000, memoryMb = 768 } = {}) {
    return new Promise((resolve, reject) => {
        const worker = new Worker(path.join(__dirname, 'readerWorker.js'), {
            workerData: { job, file, name }, resourceLimits: { maxOldGenerationSizeMb: memoryMb },
        });
        const finish = (settle, value) => { clearTimeout(timer); settle(value); worker.terminate(); };
        const timer = setTimeout(() => finish(reject, new HttpError(400, TOO_HEAVY)), timeoutMs);
        worker.once('message', ({ result, error }) => {
            if (!error) finish(resolve, result);
            else if (error.status) finish(reject, new HttpError(error.status, error.message));
            else finish(reject, Object.assign(new Error(error.message), { stack: error.stack }));
        });
        worker.once('error', (e) => finish(reject, e.code === 'ERR_WORKER_OUT_OF_MEMORY' ? new HttpError(400, TOO_HEAVY) : e));
        worker.once('exit', () => finish(reject, new Error('A leitura do arquivo parou no meio.')));
    });
}

const MAX_WAITING = 20;
let waiting = 0;
let last = Promise.resolve();

/** Um arquivo por vez: vários pesados juntos somariam a memória de todos. */
async function readFile(job, file, name, options) {
    if (waiting >= MAX_WAITING) throw new HttpError(503, 'Há muitos arquivos sendo lidos agora. Tente de novo em um minuto.');
    waiting++;
    const turn = last.then(() => run(job, file, name, options));
    last = turn.catch(() => {});
    try { return await turn; } finally { waiting--; }
}

/** O arquivo do pedido. O multer entrega o nome em latin1; os arquivos têm acento. */
const fileOf = (req) => {
    if (!req.file) throw new HttpError(400, 'Escolha um arquivo.');
    return { buffer: req.file.buffer, name: Buffer.from(req.file.originalname, 'latin1').toString('utf8') };
};

module.exports = { readFile, fileOf };
