'use strict';

/** Tela e servidor no mesmo endereço, e a trava do login atrás de um servidor web. */

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createApp } = require('../server');

const pool = { execute: async () => [[]], query: async () => [[]] };

async function open(t, options) {
    const server = createApp({ pool, secret: 'x'.repeat(40), ...options }).listen(0);
    t.after(() => server.close());
    await new Promise((resolve) => server.once('listening', resolve));
    return `http://127.0.0.1:${server.address().port}`;
}

test('serve a tela em qualquer endereço dela e deixa a API como está', async (t) => {
    const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'rc-tela-'));
    t.after(() => fs.rmSync(folder, { recursive: true, force: true }));
    fs.mkdirSync(path.join(folder, 'assets'));
    fs.writeFileSync(path.join(folder, 'index.html'), '<!doctype html><title>tela</title>');
    fs.writeFileSync(path.join(folder, 'assets', 'a-123.js'), 'ok');
    const url = await open(t, { uiFolder: folder });
    for (const address of ['/', '/dre', '/precos/fichas/3', '/entrar']) {
        const r = await fetch(url + address);
        assert.equal(r.status, 200, address);
        assert.match(await r.text(), /tela/);
        assert.equal(r.headers.get('x-frame-options'), 'DENY');
        assert.equal(r.headers.get('cache-control'), 'no-cache');
    }
    const asset = await fetch(`${url}/assets/a-123.js`);
    assert.deepEqual([asset.status, /immutable/.test(asset.headers.get('cache-control'))], [200, true]);
    // Um arquivo de versão antiga não pode voltar como se fosse a tela.
    assert.equal((await fetch(`${url}/assets/velho.js`)).status, 404);
    assert.equal((await fetch(`${url}/api/status`)).status, 200);
    assert.equal((await fetch(`${url}/api/companies`)).status, 401);
    assert.equal((await fetch(`${url}/assets/..%2f..%2fpackage.json`)).status, 404);
});

test('sem a opção ligada, o servidor não entrega tela', async (t) => {
    assert.equal((await fetch(`${await open(t, {})}/dre`)).status, 401);
});

test('o endereço de quem acessa só vem do cabeçalho quando há servidor web na frente', async (t) => {
    const tries = async (url, ip) => {
        let last;
        for (let i = 0; i < 51; i++) last = (await fetch(`${url}/api/auth/login`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Forwarded-For': ip(i) }, body: JSON.stringify({ email: `p${i}@x.test`, password: 'errada' }) })).status;
        return last;
    };
    // Sem servidor web, inventar o cabeçalho não muda o computador: a trava pega.
    assert.equal(await tries(await open(t, {}), (i) => `10.0.0.${i}`), 429);
    // Com um na frente, cada pessoa tem a própria conta de erros.
    assert.equal(await tries(await open(t, { trustProxy: 1 }), (i) => `10.0.0.${i}`), 401);
    assert.equal(await tries(await open(t, { trustProxy: 1 }), () => '10.0.0.9'), 429);
});
