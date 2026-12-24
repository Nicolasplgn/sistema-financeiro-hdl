'use strict';

/** Roda dentro da thread aberta por `reader.js`: lê um arquivo e devolve só dados. */

const { parentPort, workerData } = require('worker_threads');

const JOBS = {
    balancete: () => require('./balancete').read,
    dre: () => require('./dreSpreadsheet').parse,
};

try {
    const result = JOBS[workerData.job]()(Buffer.from(workerData.file), workerData.name);
    parentPort.postMessage({ result });
} catch (e) {
    parentPort.postMessage({ error: { status: e.status, message: e.message, stack: e.stack } });
}
