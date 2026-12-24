'use strict';

/**
 * Saúde financeira do ano: nota de 0 a 100 (com os motivos), previsão do
 * próximo mês e andamento da meta. Usa a sobra da operação, sem "outras
 * receitas": uma entrada avulsa não melhora a nota.
 */

/** Regressão linear simples: valor esperado para o próximo ponto. */
function nextByTrend(values) {
    const n = values.length;
    if (n === 0) return null;
    if (n === 1) return values[0];
    let sx = 0; let sy = 0; let sxy = 0; let sxx = 0;
    values.forEach((y, i) => { const x = i + 1; sx += x; sy += y; sxy += x * y; sxx += x * x; });
    const slope = (n * sxy - sx * sy) / (n * sxx - sx * sx);
    return Math.max(0, slope * (n + 1) + (sy - slope * sx) / n);
}

/** Começa em 50; margem e crescimento do último mês lançado somam ou tiram pontos. */
function score(months) {
    if (months.length === 0) return null;
    const last = months[months.length - 1];
    const previous = months[months.length - 2];
    const margin = last.margem_operacao;
    const motivos = [];
    let nota = 50;
    if (margin === null) motivos.push({ pontos: 0, tipo: 'margem', texto: 'O último mês não tem faturamento para medir a margem.' });
    else {
        const pontos = margin > 25 ? 30 : margin > 10 ? 15 : margin < 0 ? -30 : 0;
        nota += pontos;
        motivos.push({ pontos, tipo: 'margem', valor: margin });
    }
    if (previous) {
        const cresceu = last.faturamento > previous.faturamento;
        const variacao = previous.faturamento > 0 ? (last.faturamento / previous.faturamento - 1) * 100 : null;
        nota += cresceu ? 20 : 0;
        motivos.push({ pontos: cresceu ? 20 : 0, tipo: 'crescimento', valor: variacao });
    }
    return { nota: Math.min(100, Math.max(0, nota)), mes: last.mes, motivos };
}

function goalProgress({ goal, total, months, year, today }) {
    if (!goal) return null;
    const falta = Math.max(goal - total.faturamento, 0);
    const currentYear = Number(today.slice(0, 4));
    // Meses que ainda podem receber faturamento: os do ano sem lançamento, do mês corrente em diante.
    const from = year > currentYear ? 1 : year < currentYear ? 13 : Number(today.slice(5, 7));
    const launched = new Set(months.map((m) => Number(m.mes.slice(5, 7))));
    let restantes = 0;
    for (let m = from; m <= 12; m++) if (!launched.has(m)) restantes++;
    return {
        valor: goal,
        percentual: (total.faturamento / goal) * 100,
        falta,
        meses_restantes: restantes,
        por_mes: falta > 0 && restantes > 0 ? falta / restantes : null,
    };
}

function buildHealth({ year, today, months, total, goal }) {
    // O mês que ainda está correndo tem despesa cheia e venda pela metade: não serve de nota nem de tendência.
    const closed = months.filter((m) => !m.parcial);
    return {
        ano: year,
        nota: score(closed),
        previsao: nextByTrend(closed.map((m) => m.faturamento)),
        meta: goalProgress({ goal, total, months: closed, year, today }),
    };
}

module.exports = { buildHealth, nextByTrend, score, goalProgress };
