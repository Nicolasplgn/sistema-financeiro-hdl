'use strict';

/** Um arquivo da contabilidade, seja balancete ou DRE: descobre qual é e devolve uma leitura por mês. */

const balancete = require('./balancete');
const dreFile = require('./dreFile');

function read(buffer, filename) {
    let rows;
    try { rows = balancete.rowsOf(buffer); } catch (e) { balancete.fail(e.status ? e.message : 'Não consegui abrir este arquivo. Ele é um CSV ou Excel?'); }
    const twoSides = (() => { try { return Boolean(balancete.findHeader(rows)); } catch { return true; } })();
    if (!twoSides && dreFile.looksLikeDre(rows, filename)) return dreFile.read(buffer, filename, rows);
    try {
        return [{ tipo: 'balancete', lucro_arquivo: null, ...balancete.read(buffer, filename) }];
    } catch (error) {
        if (twoSides || !error.status) throw error;
        // Sem débito e crédito e sem o título de DRE: vale como DRE se a maior parte das contas se reconhece.
        let readings;
        try { readings = dreFile.read(buffer, filename, rows); } catch { throw error; }
        const contas = readings.flatMap((r) => r.contas);
        if (contas.filter((c) => c.linha).length < contas.length * 0.6) throw error;
        return readings;
    }
}

module.exports = { read };
