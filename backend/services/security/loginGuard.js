'use strict';

/** Segura tentativas repetidas de senha errada (por e-mail + endereço). */
function createLoginGuard({ max = 8, windowMs = 10 * 60 * 1000, now = Date.now } = {}) {
    const attempts = new Map();
    const current = (key) => {
        const a = attempts.get(key);
        if (a && now() - a.first > windowMs) { attempts.delete(key); return undefined; }
        return a;
    };
    return {
        /** Minutos até liberar; 0 = pode tentar. */
        blockedFor(key) {
            const a = current(key);
            return a && a.count >= max ? Math.max(1, Math.ceil((windowMs - (now() - a.first)) / 60000)) : 0;
        },
        fail(key) {
            const a = current(key);
            if (a) a.count++;
            else {
                if (attempts.size > 5000) attempts.clear();
                attempts.set(key, { count: 1, first: now() });
            }
        },
        success(key) { attempts.delete(key); },
    };
}

module.exports = { createLoginGuard };
