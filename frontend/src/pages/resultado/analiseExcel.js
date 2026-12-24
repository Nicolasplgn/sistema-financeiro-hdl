// Análise do período em Excel: mês a mês (com fórmulas), impostos e contas.
import { ACCOUNTING, PERCENT, cents, col, download, newWorkbook, styleHeader } from '../../utils/excel';
import { monthLabel } from '../../utils/format';

export async function exportAnalysis({ data, name }) {
  const wb = newWorkbook();
  const { meses, total: t } = data;
  const last = 3 + meses.length;

  const ws = wb.addWorksheet('Mês a mês', { views: [{ state: 'frozen', xSplit: 1, ySplit: 3 }] });
  ws.getCell('A1').value = `${name}: ${monthLabel(data.de)} a ${monthLabel(data.ate)}`;
  ws.getCell('A1').font = { bold: true, size: 14 };
  ws.getRow(3).values = ['Mês', 'Faturamento', 'Impostos', 'Compras', 'Despesas', 'Sobra da operação', 'Margem da operação', 'Outras receitas', 'Lucro líquido', 'Saídas de capital'];
  styleHeader(ws.getRow(3));
  const fill = (r, first, m, isTotal) => {
    const row = ws.getRow(r);
    const value = (c, v) => (isTotal ? { formula: `SUM(${c}4:${c}${last})`, result: cents(v) } : cents(v));
    row.values = [
      first, value('B', m.faturamento), value('C', m.impostos), value('D', m.compras), value('E', m.despesas),
      { formula: `B${r}-C${r}-D${r}-E${r}`, result: cents(m.operacao) },
      { formula: `IF(B${r}=0,0,F${r}/B${r})`, result: m.faturamento > 0 ? m.operacao / m.faturamento : 0 },
      value('H', m.outras_receitas), { formula: `F${r}+H${r}`, result: cents(m.lucro_liquido) }, value('J', m.saidas_capital),
    ];
    for (let c = 2; c <= 10; c++) row.getCell(c).numFmt = c === 7 ? PERCENT : ACCOUNTING;
    if (isTotal) { row.font = { bold: true }; row.eachCell((c) => { c.border = { top: { style: 'thin' } }; }); }
  };
  meses.forEach((m, i) => fill(4 + i, monthLabel(m.mes), m, false));
  fill(last + 1, 'Total', t, true);
  ws.columns.forEach((c, i) => { c.width = i === 0 ? 14 : 18; });

  const tx = wb.addWorksheet('Impostos', { views: [{ state: 'frozen', xSplit: 1, ySplit: 1 }] });
  const end = col(1 + meses.length);
  tx.getRow(1).values = ['Imposto', ...meses.map((m) => monthLabel(m.mes)), 'Total'];
  styleHeader(tx.getRow(1));
  data.tributos.forEach((x, i) => {
    const row = tx.getRow(2 + i);
    row.values = [x.label, ...meses.map((m) => cents(m.tributos[x.id])), { formula: `SUM(B${2 + i}:${end}${2 + i})`, result: cents(t.tributos[x.id]) }];
  });
  const lastTax = 1 + data.tributos.length;
  const sum = tx.getRow(lastTax + 1);
  sum.values = ['Total', ...meses.map((m, i) => ({ formula: `SUM(${col(2 + i)}2:${col(2 + i)}${lastTax})`, result: cents(m.impostos) })), { formula: `SUM(${col(2 + meses.length)}2:${col(2 + meses.length)}${lastTax})`, result: cents(t.impostos) }];
  sum.font = { bold: true };
  tx.eachRow((row, r) => { if (r > 1) row.eachCell((c, n) => { if (n > 1) c.numFmt = ACCOUNTING; }); });
  tx.columns.forEach((c, i) => { c.width = i === 0 ? 20 : 15; });

  if (data.contas.length > 0) {
    const ac = wb.addWorksheet('Contas', { views: [{ state: 'frozen', ySplit: 1 }] });
    ac.getRow(1).values = ['Tipo', 'Conta', 'Categoria', 'Total'];
    styleHeader(ac.getRow(1));
    data.contas.forEach((c) => { ac.addRow([c.tipo === 'REVENUE' ? 'Entrada' : 'Saída', c.nome, c.categoria || '', cents(c.total)]).getCell(4).numFmt = ACCOUNTING; });
    [12, 54, 40, 18].forEach((w, i) => { ac.getColumn(i + 1).width = w; });
    ac.autoFilter = { from: 'A1', to: `D${1 + data.contas.length}` };
  }
  await download(wb, `analise_${name}_${data.de}_a_${data.ate}`);
}
