'use strict';

/** Custos já cadastrados em Preços → sugestões de contas mensais. Função pura. */

const { num } = require('../../lib/http');

const fold = (s) => String(s ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toUpperCase();
/** "ENERGIA ELÉTRICA" → "Energia elétrica" */
const calm = (name) => {
    const value = String(name ?? '').trim();
    if (value !== value.toUpperCase()) return value;
    return value.charAt(0) + value.slice(1).toLowerCase();
};

// Na ordem: "aluguel de sistema" é sistema, e "taxa de manutenção de conta" é tarifa de banco.
const GUESSES = [
    [/SISTEMA|SOFTWARE|ASSINATURA|LICENCA/, 'Sistemas e assinaturas'],
    [/(TAXA|TENCAO) DE CONTA|TARIFA|BANCO|BANCARI/, 'Tarifas de banco'],
    [/JUROS|MULTA/, 'Juros e multas'],
    [/ALUGUEL|LOCACAO/, 'Aluguel'],
    [/ENERGIA|\bLUZ\b/, 'Energia elétrica'],
    [/AGUA|ESGOTO/, 'Água'],
    [/INTERNET|TELEFON|CELULAR/, 'Internet e telefone'],
    [/EXAME|MEDICINA|SEGURANCA DO TRABALHO|\bEPI/, 'Exames e segurança do trabalho'],
    [/VALE|BENEFICIO|REFEICAO|ALIMENTACAO|PLANO DE SAUDE/, 'Benefícios e vales'],
    [/HONORARIO|CONTADOR|CONTABIL|ADVOG/, 'Contador e advogado'],
    [/MANUTENCAO|CONSERTO|REPARO/, 'Manutenção e consertos'],
    [/ESCRITORIO|LIMPEZA|PAPELARIA/, 'Material de escritório e limpeza'],
    [/TERCEIR/, 'Serviços de terceiros'],
    [/SEGURO/, 'Seguros'],
    [/COMISS/, 'Comissões'],
    [/FRETE|ENTREGA/, 'Frete de entrega'],
    [/PROPAGANDA|MARKETING|PUBLICIDADE/, 'Propaganda e marketing'],
    [/COMBUSTIVEL|VIAGE/, 'Viagens e combustível'],
    [/IPTU|ALVARA/, 'IPTU, alvarás e taxas'],
];

function suggestionsFrom({ fixed, payroll, prolabore, categories, taken }) {
    const byName = new Map(categories.map((c) => [fold(c.name), c.id]));
    const byLine = (line) => categories.find((c) => c.dre_line === line)?.id ?? null;
    const other = byName.get(fold('Outras despesas')) ?? byLine('desp_administrativas');
    const category = (name) => byName.get(fold(GUESSES.find(([test]) => test.test(fold(name)))?.[1])) ?? other;
    const item = (origin, nome, valor, day, previous, categoryId, extra = {}) => ({ origin, nome, valor: Math.round(num(valor) * 100) / 100, day, previous_month: previous, category_id: categoryId, ja_tem: taken.has(origin), ...extra });
    // A folha entra como uma linha só, sem nomes: o Caixa pode ser visto por quem não deve ver salário.
    return [
        num(payroll?.total) > 0 && item('payroll', 'Folha de pagamento', payroll.total, 5, true, byName.get(fold('Folha de pagamento')) ?? byLine('desp_pessoal') ?? other, { pessoas: Number(payroll.pessoas) }),
        num(prolabore?.total) > 0 && item('prolabore', 'Pró-labore', prolabore.total, 5, true, byName.get(fold('Pró-labore')) ?? byLine('desp_pessoal') ?? other, { pessoas: Number(prolabore.pessoas) }),
        ...fixed.map((f) => item(`fixed:${f.id}`, calm(f.name), f.amount, 10, false, category(f.name))),
    ].filter(Boolean);
}

module.exports = { suggestionsFrom, calm };
