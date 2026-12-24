// Contas do balancete lido: onde cada uma entra e quanto soma. O servidor refaz esta conta ao gravar.

/** Conta que não entra no resultado (banco, clientes, estoque). */
export const OUT = 'fora';

const cents = (v) => Math.round(v * 100);

/** A mesma conta em outro arquivo (ou no mês seguinte) tem o mesmo código e nome. */
export const accountKey = (c) => `${c.codigo}|${c.nome}`;

/** Linha escolhida por quem importa ou, sem escolha, a sugerida. */
export const lineIn = (c, choices) => choices[accountKey(c)] ?? c.linha;

/** Quanto a conta soma na linha: venda é crédito menos débito; o resto, débito menos crédito. */
export const valueIn = (c, line) => {
  if (!line || line.id === OUT) return 0;
  const v = (cents(c.credito) - cents(c.debito)) / 100;
  if (line.id === 'capital') return c.saldo ? c.debito : Math.abs(v);
  return line.type === 'REVENUE' ? v : -v || 0;
};

/** As linhas do resultado que uma conta pode receber, na ordem da DRE: { id: linha }. */
export const linesById = (lines) => new Map(lines.filter((l) => l.column).map((l) => [l.id, l]));

/** Soma por linha e por grupo, e o que sobra. */
export const summarize = (contas, choices, byId) => {
  const porLinha = new Map();
  let pendentes = 0;
  for (const c of contas) {
    const id = lineIn(c, choices);
    if (!id) { pendentes += 1; continue; }
    const line = byId.get(id);
    if (line) porLinha.set(id, (porLinha.get(id) ?? 0) + cents(valueIn(c, line)));
  }
  const grupo = (name) => [...porLinha].filter(([id]) => byId.get(id).group === name).reduce((a, [, v]) => a + v, 0);
  const g = { vendas: grupo('Vendas'), impostos: grupo('Impostos'), compras: grupo('Compras'), despesas: grupo('Despesas'), outras: grupo('Fora da venda') };
  const operacao = g.vendas - g.impostos - g.compras - g.despesas;
  const reais = (o) => Object.fromEntries(Object.entries(o).map(([k, v]) => [k, v / 100]));
  return {
    pendentes,
    linhas: [...byId.values()].filter((l) => porLinha.get(l.id)).map((l) => ({ ...l, valor: porLinha.get(l.id) / 100 })),
    ...reais({ ...g, operacao, lucro: operacao + g.outras, capital: porLinha.get('capital') ?? 0 }),
  };
};
