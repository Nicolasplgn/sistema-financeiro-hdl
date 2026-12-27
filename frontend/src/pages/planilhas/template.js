// Monta os modelos em Excel: a aba para preencher já com listas e formatos, um
// exemplo à parte e as instruções. O que cada coluna aceita vem do servidor.
import { col, download, newWorkbook, styleHeader } from '../../utils/excel';
import { MONTHS_SHORT } from '../../utils/format';

const FORMAT = { valor: (c) => (c.decimals > 2 ? '#,##0.00##' : '#,##0.00'), percentual: () => '0.00', quantidade: () => '0.####', data: () => 'dd/mm/yyyy', cnpj: () => '@', texto: () => '@', escolha: () => '@' };
const ROOM = 300; // linhas prontas para digitar, além das preenchidas
const INPUT = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFFFF9DB' } };
const HINT = { color: { argb: 'FF5B6B66' }, italic: true };

const cellValue = (v, c) => (v === '' || v === null || v === undefined ? null : c.type === 'data' && /^\d{4}-\d{2}-\d{2}/.test(v) ? new Date(`${String(v).slice(0, 10)}T00:00:00Z`) : v);

/** Texto do que a coluna aceita, para a aba de instruções. */
const accepts = (c) => {
  if (c.type === 'escolha') return c.choices.length <= 8 ? `Um destes: ${c.choices.join(', ')}.` : 'Escolha na lista da célula.';
  return { valor: 'Valor em reais.', percentual: 'Percentual. Escreva 5 para 5%.', quantidade: 'Número.', data: 'Data, como 05/01/2026.', cnpj: 'Com ou sem pontuação.', texto: 'Texto.' }[c.type];
};

export async function downloadModel(model) {
  const wb = newWorkbook();
  const filled = model.abas.some((a) => a.linhas.length > 0);
  const lists = [];

  for (const aba of model.abas) {
    const ws = wb.addWorksheet(aba.nome, { views: [{ state: 'frozen', ySplit: 1, xSplit: filled ? 2 : 1 }] });
    const lead = filled ? [{ header: model.codigo, width: 11 }] : [];
    ws.columns = [...lead, ...aba.colunas.map((c) => ({ header: `${c.title}${c.required ? ' *' : ''}`, width: c.width ?? 18 }))];
    styleHeader(ws.getRow(1));
    aba.linhas.forEach((l) => ws.addRow(filled ? [l[0], ...aba.colunas.map((c, i) => cellValue(l[i + 1], c))] : aba.colunas.map((c, i) => cellValue(l[i + 1], c))));
    const last = 1 + aba.linhas.length + ROOM;
    if (filled) for (let r = 2; r <= last; r++) ws.getCell(r, 1).font = HINT;
    aba.colunas.forEach((c, i) => {
      const at = i + 1 + lead.length;
      if (c.type === 'escolha' && c.choices.length > 0) lists.push({ title: c.title, choices: c.choices });
      const source = c.type === 'escolha' && c.choices.length > 0 ? `Listas!$${col(lists.length)}$2:$${col(lists.length)}$${c.choices.length + 1}` : null;
      for (let r = 2; r <= last; r++) {
        const cell = ws.getCell(r, at);
        cell.numFmt = FORMAT[c.type](c);
        cell.fill = INPUT;
        if (source) cell.dataValidation = { type: 'list', allowBlank: true, formulae: [source], showErrorMessage: true, errorTitle: c.title, error: 'Escolha uma opção da lista.' };
      }
    });
  }

  const guide = wb.addWorksheet('Instruções');
  guide.columns = [{ width: 26 }, { width: 24 }, { width: 14 }, { width: 80 }];
  guide.addRow([`${model.label}${model.empresa ? `: ${model.empresa}` : ''}`]).font = { bold: true, size: 14 };
  [
    'Preencha as linhas amarelas e envie este mesmo arquivo em Planilhas. Antes de gravar, o sistema mostra o que vai mudar.',
    model.so_novas ? 'Conta que já está no sistema, igual, é ignorada: enviar o mesmo arquivo de novo não repete nada.' : 'Célula vazia não apaga o que já está no sistema, e linha que você tirar da planilha continua cadastrada.',
    filled ? `Não mexa na coluna "${model.codigo}": é por ela que o sistema sabe qual cadastro mudar. Em linha nova, deixe o código vazio.` : 'Quem já está cadastrado com o mesmo nome ou CNPJ é atualizado, não repetido.',
  ].forEach((t) => guide.addRow([t]));
  guide.addRow([]);
  styleHeader(guide.addRow(['Aba', 'Coluna', 'Obrigatória', 'O que escrever']));
  model.abas.forEach((a) => a.colunas.forEach((c) => guide.addRow([a.nome, c.title, c.required ? 'Sim' : '', `${accepts(c)}${c.hint ? ` ${c.hint}` : ''}`])));

  const example = wb.addWorksheet('Exemplo');
  model.abas.forEach((a) => {
    example.addRow([a.nome]).font = { bold: true };
    styleHeader(example.addRow(a.colunas.map((c) => c.title)));
    example.addRow(a.colunas.map((c) => c.example));
    example.addRow([]);
  });
  example.columns.forEach((c) => { c.width = 24; });

  const helper = wb.addWorksheet('Listas', { state: 'hidden' });
  lists.forEach((l, i) => { helper.getColumn(i + 1).values = [l.title, ...l.choices]; });
  await download(wb, `${model.label}${model.empresa ? ` ${model.empresa}` : ''}${filled ? '' : ' modelo'}`);
}

/** Ordem da DRE: é a que o contador espera ver. */
const PARTS = [
  { title: 'Receita bruta', groups: ['Vendas'], sign: 1 },
  { title: 'Impostos sobre a venda', ids: ['ded_icms', 'ded_difal', 'ded_pis', 'ded_cofins', 'ded_iss', 'ded_telecom'], sign: -1 },
  { title: 'Custos', groups: ['Compras'], sign: -1 },
  { title: 'Despesas operacionais', groups: ['Despesas'], sign: -1 },
  { title: 'Outros resultados', groups: ['Fora da venda'], sign: 1 },
  { title: 'Impostos sobre o lucro', ids: ['irpj', 'csll'], sign: -1 },
];

/** Modelo da DRE: contas nas linhas, meses nas colunas, tudo positivo; o lucro é fórmula. */
export async function downloadDreModel({ lines, company, year }) {
  const wb = newWorkbook();
  const ws = wb.addWorksheet('DRE', { views: [{ state: 'frozen', ySplit: 4, xSplit: 1 }] });
  ws.columns = [{ width: 40 }, ...MONTHS_SHORT.map(() => ({ width: 14 }))];
  ws.addRow([company.name]).font = { bold: true, size: 14 };
  ws.addRow([company.tax_id ? `CNPJ ${company.tax_id}` : 'Demonstração do resultado']);
  ws.addRow(['Escreva os valores positivos. Preencha só os meses que quiser enviar.']).font = HINT;
  styleHeader(ws.addRow(['Conta', ...MONTHS_SHORT.map((m) => `${m}/${year}`)]));
  const plus = [];
  const minus = [];
  for (const part of PARTS) {
    const own = lines.filter((l) => l.id !== 'capital' && (part.ids ? part.ids.includes(l.id) : part.groups.includes(l.group)));
    ws.addRow([part.title]).font = { bold: true };
    own.forEach((l) => {
      const row = ws.addRow([l.label]);
      row.getCell(1).alignment = { indent: 2 };
      MONTHS_SHORT.forEach((_, i) => { const c = row.getCell(i + 2); c.fill = INPUT; c.numFmt = '#,##0.00'; });
      (part.sign > 0 ? plus : minus).push(row.number);
    });
  }
  const total = ws.addRow(['Lucro líquido']);
  total.font = { bold: true };
  // Sem resultado gravado: quem não recalcula ao salvar não manda um lucro zero falso.
  MONTHS_SHORT.forEach((_, i) => {
    const c = col(i + 2);
    total.getCell(i + 2).value = { formula: `${plus.map((r) => `${c}${r}`).join('+')}-${minus.map((r) => `${c}${r}`).join('-')}` };
    total.getCell(i + 2).numFmt = '#,##0.00;[Red]-#,##0.00';
  });
  await download(wb, `DRE ${company.trade_name || company.name} ${year}`);
}
