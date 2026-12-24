'use strict';

/**
 * O que a tela Início mostra: situação de cada mês do ano e a lista do que
 * falta fazer, cada item com o endereço da tela que o resolve. Funções puras:
 * quem busca no banco é a rota.
 */

const { byMonth, sumTotals } = require('./totals');

const MONTH_NAMES = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];
const monthName = (key) => MONTH_NAMES[Number(key.slice(5, 7)) - 1];
const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1);
const brl = (v) => v.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL', minimumFractionDigits: 0, maximumFractionDigits: 0 }).replace(/\u00a0/g, ' ');
const plural = (n, one, many) => `${n.toLocaleString('pt-BR')} ${n === 1 ? one : many}`;
const list = (items) => (items.length < 2 ? items.join('') : `${items.slice(0, -1).join(', ')} e ${items[items.length - 1]}`);

const SIGLAS = /^(B2B|B2C|PF|PJ|CIF|FOB|PR|SC|SP|RS|RJ|MG|MT|MS|GO|DF|BA|CE|PE)$/;
/** "VENDAS B2B DENTRO DO PR" → "B2B dentro do PR", como a tela de preços mostra. */
const channelName = (channel) => {
    const name = String(channel?.name ?? '').trim();
    const calm = name === name.toUpperCase() ? name.split(/\s+/).map((w) => (SIGLAS.test(w) || /\d/.test(w) ? w : w.toLowerCase())).join(' ') : name;
    return cap(calm.replace(/^vendas\s+/i, ''));
};

/** "junho a novembro", "março", "março, maio e junho". */
function monthRange(keys) {
    const nums = keys.map((k) => Number(k.slice(5, 7)));
    const consecutive = nums.every((n, i) => i === 0 || n === nums[i - 1] + 1);
    if (keys.length > 2 && consecutive) return `${monthName(keys[0])} a ${monthName(keys[keys.length - 1])}`;
    return list(keys.map(monthName));
}

/**
 * Situação dos 12 meses do ano.
 *   lancado  = tem valores    pendente = já terminou e está vazio
 *   aberto   = mês corrente   futuro   = ainda não chegou
 *   antes    = anterior ao primeiro mês lançado da empresa (não é cobrança)
 */
function monthStatus({ year, launched, firstMonth, today }) {
    const now = today.slice(0, 7);
    return Array.from({ length: 12 }, (_, i) => {
        const mes = `${year}-${String(i + 1).padStart(2, '0')}`;
        const situacao = launched.has(mes) ? 'lancado'
            : mes > now ? 'futuro'
            : mes === now ? 'aberto'
            : !firstMonth || mes < firstMonth ? 'antes'
            : 'pendente';
        return { mes, situacao };
    });
}

function monthPending(meses) {
    const missing = meses.filter((m) => m.situacao === 'pendente').map((m) => m.mes);
    if (missing.length === 0) return [];
    return [{
        id: 'meses',
        nivel: 'acao',
        titulo: plural(missing.length, 'mês sem lançamento', 'meses sem lançamento'),
        detalhe: `${cap(monthRange(missing))} de ${missing[0].slice(0, 4)}`,
        acao: { texto: `Lançar ${monthName(missing[0])}`, para: `/resultado/meses/${missing[0]}` },
    }];
}

/** Meses com valores que fogem do padrão: pedem uma conferência, não um cadastro. */
function unusualMonths(months, total) {
    const out = [];
    for (const m of months.filter((x) => !x.parcial)) {
        if (m.outras_receitas > 0.5 * m.faturamento && m.outras_receitas > 0.1 * total.faturamento) {
            const share = total.lucro_liquido > 0 ? m.outras_receitas / total.lucro_liquido : 0;
            out.push({
                id: `outras:${m.mes}:${Math.round(m.outras_receitas)}`,
                nivel: 'conferir',
                titulo: `${cap(monthName(m.mes))} tem ${brl(m.outras_receitas)} em outras receitas`,
                detalhe: share > 0.5 ? 'Sozinho, é mais da metade do lucro do ano. Confira se é mesmo receita.' : 'É muito para o tamanho do faturamento do mês. Confira se é mesmo receita.',
                acao: { texto: 'Conferir', para: `/resultado/meses/${m.mes}` },
                dispensavel: true,
            });
        }
        if (m.operacao < -0.005) {
            out.push({
                id: `prejuizo:${m.mes}:${Math.round(m.operacao)}`,
                nivel: 'conferir',
                titulo: `${cap(monthName(m.mes))} fechou no vermelho em ${brl(-m.operacao)}`,
                detalhe: m.faturamento > 0 ? 'Impostos, compras e despesas passaram do que foi vendido.' : 'O mês tem gastos, mas nenhum faturamento.',
                acao: { texto: 'Ver o mês', para: `/resultado/meses/${m.mes}` },
                dispensavel: true,
            });
        }
    }
    return out;
}

/** Mês somado das contas do Caixa só com saídas: falta lançar as vendas, senão ele aparece no vermelho. */
function salesPending(months, sources) {
    return months.filter((m) => sources.get(m.mes) === 'contas' && m.faturamento === 0 && m.impostos + m.compras + m.despesas > 0).map((m) => ({
        id: `sem-venda:${m.mes}`,
        nivel: 'acao',
        titulo: `${cap(monthName(m.mes))} ainda não tem venda lançada`,
        detalhe: `Já tem ${brl(m.impostos + m.compras + m.despesas)} de gastos no resultado. Lance no Caixa o que foi vendido no mês.`,
        acao: { texto: 'Lançar venda', para: '/caixa?nova=entrada' },
    }));
}

/** Despesas que só têm o total, sem as contas do balancete. */
function detailPending(coverage) {
    if (!coverage || coverage.percentual === null || coverage.percentual >= 90) return [];
    const missing = coverage.meses_sem_detalhe;
    return [{
        id: 'detalhe',
        nivel: 'acao',
        titulo: `${Math.round(100 - coverage.percentual)}% das despesas estão sem conta`,
        detalhe: `${cap(monthRange(missing))}: com o balancete, o Resultado separa pessoal, comerciais e administrativas.`,
        acao: { texto: 'Importar balancete', para: '/resultado/meses?importar=balancete' },
    }];
}

function pricingPending(painel) {
    if (!painel) return [];
    const { canais, produtos, precos, avisos } = painel;
    if (canais.length === 0 && produtos.length === 0) return [];
    const out = [];
    const nome = (p) => p.sku || p.name;
    const semFicha = produtos.filter((p) => p.itens === 0);
    const semBase = precos.filter((p) => p.status === 'SEM_BASE').length;
    const inviaveis = precos.filter((p) => p.status === 'INVIAVEL');
    const ok = precos.filter((p) => p.status === 'OK');
    const canal = new Map(canais.map((c) => [c.id, c]));
    const produto = new Map(produtos.map((p) => [p.id, p]));

    if (semBase > 0) {
        const semMeta = canais.filter((c) => !(Number(c.sales_target) > 0));
        const semRateio = painel.parametros?.rateio_total ? [] : produtos.filter((p) => !(Number(p.allocation_percent) > 0));
        const motivos = [
            semMeta.length > 0 && `${plural(semMeta.length, 'canal', 'canais')} sem meta de venda`,
            semRateio.length > 0 && `${plural(semRateio.length, 'modelo', 'modelos')} com rateio zero`,
        ].filter(Boolean);
        out.push({
            id: 'precos-sem-base',
            nivel: 'acao',
            titulo: `${semBase} de ${precos.length} preços ainda sem cálculo`,
            detalhe: `${cap(list(motivos)) || 'Falta meta no canal ou rateio no modelo'}.`,
            acao: { texto: 'Completar rateio', para: '/precos/canais' },
        });
    }

    const semLucro = ok.filter((p) => !(Number(canal.get(p.channel_id)?.profit_margin_percent) > 0));
    if (semLucro.length > 0) {
        const first = semLucro[0];
        const canaisSemLucro = [...new Set(semLucro.map((p) => channelName(canal.get(p.channel_id))))];
        out.push({
            id: 'lucro-zero',
            nivel: 'conferir',
            titulo: semLucro.length === 1 ? '1 preço calculado com lucro zero' : `${semLucro.length} preços calculados com lucro zero`,
            detalhe: `${list(canaisSemLucro)}: o preço só cobre os custos.`,
            acao: { texto: 'Definir lucro', para: `/precos/${produto.get(first.product_id)?.id}/${first.channel_id}` },
        });
    }
    if (inviaveis.length > 0) {
        const first = inviaveis[0];
        out.push({
            id: 'precos-inviaveis',
            nivel: 'conferir',
            titulo: `${plural(inviaveis.length, 'preço impossível', 'preços impossíveis')} de fechar`,
            detalhe: `Os encargos passam de 100% em ${channelName(canal.get(first.channel_id))}. Aumente a meta ou reduza a estrutura.`,
            acao: { texto: 'Ver o canal', para: '/precos/canais' },
        });
    }
    if (avisos.length > 0) {
        out.push({
            id: 'rateio-100',
            nivel: 'acao',
            titulo: 'O rateio não fecha em 100%',
            detalhe: avisos[0],
            acao: { texto: 'Ajustar rateio', para: '/precos/canais' },
        });
    }
    if (semFicha.length > 0) {
        out.push({
            id: 'sem-ficha',
            nivel: 'acao',
            titulo: `${plural(semFicha.length, 'modelo', 'modelos')} sem ficha técnica`,
            detalhe: `${list(semFicha.slice(0, 4).map(nome))}${semFicha.length > 4 ? '…' : ''}: sem componentes não há custo de compra.`,
            acao: { texto: 'Montar ficha', para: `/precos/fichas/${semFicha[0].id}` },
        });
    }
    return out;
}

function goalPending({ goal, year, hasData, currentYear }) {
    if (goal || !hasData || year !== currentYear) return [];
    return [{
        id: 'meta',
        nivel: 'acao',
        titulo: `${year} está sem meta de faturamento`,
        detalhe: 'Com a meta, o sistema mostra quanto falta e quanto vender por mês.',
        acao: { texto: 'Definir meta', para: '/resultado/saude?meta=1' },
    }];
}

/**
 * Junta tudo. `dismissed` são os ids que a pessoa marcou como "já conferi";
 * como o id leva o valor, se o número mudar o aviso volta.
 */
function buildOverview({ year, today, entries, previousEntries = [], firstMonth, coverage, painel, goal, dismissed = new Set() }) {
    const months = byMonth(entries);
    const launched = new Set(months.map((m) => m.mes));
    const meses = monthStatus({ year, launched, firstMonth, today })
        .map((m) => ({ ...m, ...(months.find((x) => x.mes === m.mes) ?? {}) }));
    const sources = new Map(entries.map((e) => [String(e.period_start).slice(0, 7), e.origem]));
    const total = sumTotals(months);
    const currentYear = Number(today.slice(0, 4));

    // Mesmos meses do ano anterior: só compara o que é comparável.
    const sameMonths = byMonth(previousEntries).filter((m) => launched.has(`${year}${m.mes.slice(4)}`));

    const pendencias = [
        ...monthPending(meses),
        ...salesPending(months, sources),
        ...unusualMonths(months, total),
        ...pricingPending(painel),
        ...detailPending(coverage),
        ...goalPending({ goal, year, hasData: months.length > 0, currentYear }),
    ].filter((p) => !dismissed.has(p.id));

    return {
        ano: year,
        meses,
        meses_lancados: months.length,
        total,
        anterior: sameMonths.length > 0 ? { ano: year - 1, meses: sameMonths.length, total: sumTotals(sameMonths) } : null,
        meta: goal ?? null,
        pendencias,
    };
}

module.exports = {
    buildOverview, monthStatus, monthRange, monthPending, salesPending, unusualMonths, detailPending, pricingPending, goalPending,
};
