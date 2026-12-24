'use strict';

/**
 * Segura tentativas repetidas de senha errada, por conta (e-mail + endereço) e
 * por endereço, para não dar para testar uma senha em muitas contas.
 *
 * A tentativa conta na entrada, antes de consultar o banco: se contasse só
 * depois, várias enviadas ao mesmo tempo passariam juntas pelo limite.
 */
function createLoginGuard({ max = 8, maxPerAddress = 50, windowMs = 10 * 60 * 1000, maxKeys = 5000, now = Date.now } = {}) {
    const table = (limit) => {
        const attempts = new Map();
        const expired = (a) => now() - a.first > windowMs;
        const live = (key) => {
            const a = attempts.get(key);
            if (a && expired(a)) { attempts.delete(key); return undefined; }
            return a;
        };
        /** Abre espaço sem soltar ninguém: saem as vencidas e, se precisar, a mais antiga que não está bloqueada. */
        const makeRoom = () => {
            for (const [key, a] of attempts) if (expired(a)) attempts.delete(key);
            if (attempts.size < maxKeys) return;
            for (const [key, a] of attempts) if (a.count < limit) { attempts.delete(key); return; }
        };
        return {
            /** Milissegundos até liberar; 0 = pode tentar. */
            wait(key) { const a = live(key); return a && a.count >= limit ? windowMs - (now() - a.first) : 0; },
            add(key) {
                const a = live(key);
                if (a) { a.count++; return; }
                if (attempts.size >= maxKeys) makeRoom();
                attempts.set(key, { count: 1, first: now() });
            },
            giveBack(key) { const a = live(key); if (a && --a.count <= 0) attempts.delete(key); },
            clear(key) { attempts.delete(key); },
        };
    };
    const accounts = table(max);
    const addresses = table(maxPerAddress);
    const account = (email, address) => `${email}|${address}`;

    return {
        /** Conta a tentativa e devolve 0, ou devolve os minutos de espera sem contar. */
        enter(email, address) {
            const wait = Math.max(accounts.wait(account(email, address)), addresses.wait(address));
            if (wait > 0) return Math.max(1, Math.ceil(wait / 60000));
            accounts.add(account(email, address));
            addresses.add(address);
            return 0;
        },
        /** Senha certa: a conta volta ao zero e o endereço recupera esta tentativa. */
        success(email, address) { accounts.clear(account(email, address)); addresses.giveBack(address); },
        /** A falha foi do servidor, não da pessoa. */
        undo(email, address) { accounts.giveBack(account(email, address)); addresses.giveBack(address); },
    };
}

module.exports = { createLoginGuard };
