'use strict';

/**
 * Chave que assina os logins. Vem de JWT_SECRET no .env; sem ela, é gerada uma
 * vez por instalação e guardada em backend/.jwt-secret (fora do git). Nunca há
 * uma chave padrão no código: com ela, qualquer um poderia forjar um login.
 */

const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

function loadJwtSecret(file = path.join(__dirname, '..', '..', '.jwt-secret')) {
    if (process.env.JWT_SECRET) return process.env.JWT_SECRET;
    try {
        const saved = fs.readFileSync(file, 'utf8').trim();
        if (saved.length >= 32) return saved;
    } catch { /* primeira execução */ }
    const secret = crypto.randomBytes(48).toString('hex');
    fs.writeFileSync(file, secret, { mode: 0o600 });
    return secret;
}

module.exports = { loadJwtSecret };
