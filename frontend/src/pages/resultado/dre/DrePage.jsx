// DRE: Demonstração do Resultado do Exercício (Lei 6.404/76, art. 187; CPC 26).
import React, { useMemo, useState } from 'react';
import { AlertTriangle, CheckCircle2, ChevronDown, ChevronRight, FileSpreadsheet, Printer } from 'lucide-react';
import { Link } from 'react-router-dom';
import { toast } from 'sonner';
import { useSession } from '../../../app/SessionContext';
import { useLoad } from '../../../hooks/useLoad';
import { useYear } from '../../../hooks/useYear';
import { Alert, Button, ButtonLink, EmptyState, Figures, Loading, LoadError, Panel, Section, Segmented, Select, Toggle } from '../../../components/ui';
import { SheetFrame } from '../../../components/ui/sheet';
import RunningNote from '../../../components/RunningNote';
import YearPicker from '../../../components/YearPicker';
import { cx } from '../../../utils/cx';
import { brl, brl0, MONTHS_LONG, pct, plural, REGIME_LABEL } from '../../../utils/format';
import { acc, accPct } from './accounting';
import AccountsModal from './AccountsModal';
import DreCharts from './DreCharts';
import { buildColumns, indicators, VIEWS } from './dreModel';

/** Preferência guardada neste navegador. */
const usePreference = (key, initial) => {
  const [value, setValue] = useState(() => localStorage.getItem(key) || initial);
  return [value, (v) => { localStorage.setItem(key, v); setValue(v); }];
};

const ROW = { group: 'font-semibold', item: '', subtotal: 'font-semibold !bg-surface-3', result: 'font-bold !bg-done !text-done-ink' };

const Checks = ({ conf, year, hasPrevious }) => {
  const item = (ok, text) => <li className="flex items-start gap-2">{ok ? <CheckCircle2 size={16} className="text-pos mt-0.5 shrink-0" aria-label="Certo" /> : <AlertTriangle size={16} className="text-warn mt-0.5 shrink-0" aria-label="Atenção" />}<span>{text}</span></li>;
  return (
    <ul className="grid gap-x-8 gap-y-1.5 md:grid-cols-2 text-sm">
      {item(conf.confere, conf.confere ? 'O lucro é igual ao dos lançamentos' : `O lucro difere em ${brl(conf.diferenca)} dos lançamentos`)}
      {item(conf.meses_lancados === 12, `${conf.meses_lancados} de 12 meses lançados`)}
      {conf.despesas_detalhadas_percentual !== null && item(conf.despesas_detalhadas_percentual >= 90, `${pct(conf.despesas_detalhadas_percentual, 0)} das despesas têm a conta detalhada`)}
      {item(hasPrevious, hasPrevious ? `Dá para comparar com ${year - 1}` : `Não há lançamentos em ${year - 1} para comparar`)}
    </ul>
  );
};

const Statement = ({ data, year }) => {
  const [view, setView] = usePreference('rc_dre_view', 'mensal');
  const [avBase, setAvBase] = usePreference('rc_dre_av', 'receita_bruta');
  const [hideZero, setHideZero] = useState(true);
  const [collapsed, setCollapsed] = useState({});
  const [drill, setDrill] = useState(null);
  const [exporting, setExporting] = useState(false);

  const model = useMemo(() => {
    const { lines } = data.atual;
    return {
      lines,
      lineById: Object.fromEntries(lines.map((l) => [l.id, l])),
      byId: Object.fromEntries(lines.map((l) => [l.id, l.total])),
      prevByLine: Object.fromEntries(data.anterior.lines.map((l) => [l.id, l])),
      monthsWithData: data.atual.months.map((m) => m.hasEntry),
      accountLines: new Set(data.atual.accounts.map((a) => a.line)),
    };
  }, [data]);
  const { lines, lineById, byId, prevByLine, monthsWithData, accountLines } = model;
  const conf = data.atual.conferencia;
  const ind = indicators(lines, monthsWithData, data.meta_faturamento);
  const columns = buildColumns({ view, year, prevByLine, base: avBase, monthsWithData, baseTotal: byId[avBase], prevBaseTotal: prevByLine[avBase]?.total ?? 0 });
  const isZero = (l) => l.values.every((v) => Math.abs(v) < 0.005) && (view !== 'comparativo' || Math.abs(prevByLine[l.id]?.total ?? 0) < 0.005);
  const visible = lines.filter((l) => l.kind !== 'item' || (!collapsed[l.parent] && !(hideZero && isZero(l))));
  const groups = lines.filter((l) => l.kind === 'group').map((l) => l.id);
  const allCollapsed = groups.every((g) => collapsed[g]);
  const first = monthsWithData.indexOf(true);
  const last = monthsWithData.lastIndexOf(true);
  const period = first === last ? `${MONTHS_LONG[first]} de ${year}` : `${MONTHS_LONG[first]} a ${MONTHS_LONG[last]} de ${year}`;

  const excel = async () => {
    setExporting(true);
    try { const { exportDreExcel } = await import('./dreExcel'); await exportDreExcel({ data, avBase }); } catch { toast.error('Não foi possível gerar o Excel.'); } finally { setExporting(false); }
  };

  return (
    <div className="space-y-10 print:space-y-4">
      <div className="space-y-5 print:space-y-3">
        <RunningNote months={data.atual.months.filter((m) => m.parcial).map((m) => `${year}-${String(m.month).padStart(2, '0')}`)} />
        <Panel>
          <div className="flex flex-wrap justify-between gap-x-8 gap-y-4">
            <div className="max-w-2xl print:max-w-none">
              <h2 className="text-lg sm:text-xl font-heavy">Demonstração do Resultado do Exercício</h2>
              <p className="mt-1 font-semibold">{data.empresa.razao_social || data.empresa.nome}</p>
              <p className="text-ink-2">CNPJ {data.empresa.cnpj || 'não informado'}, {REGIME_LABEL[data.empresa.regime] || data.empresa.regime}. Período de {period}, em reais.</p>
            </div>
            <div className="flex flex-wrap items-start gap-2 print:hidden">
              <Button icon={FileSpreadsheet} loading={exporting} onClick={excel}>Excel com fórmulas</Button>
              <Button icon={Printer} onClick={() => window.print()}>Imprimir ou PDF</Button>
            </div>
          </div>
          <div className="mt-4 pt-4 border-t border-line print:hidden"><Checks conf={conf} year={year} hasPrevious={data.anterior.tem_dados} /></div>
        </Panel>
        <Figures className="print:hidden" items={[
          { label: 'Receita líquida', value: brl0(ind.receitaLiquida), hint: `bruta de ${brl0(ind.receitaBruta)}` },
          { label: 'Margem bruta', value: pct(ind.margemBruta, 1), hint: `lucro bruto de ${brl0(ind.lucroBruto)}` },
          { label: 'Margem operacional', value: pct(ind.margemOperacional, 1), hint: `EBIT de ${brl0(ind.ebit)}`, tone: ind.ebit < 0 ? 'neg' : undefined },
          { label: 'Margem líquida', value: pct(ind.margemLiquida, 1), hint: `lucro de ${brl0(ind.lucroLiquido)}`, tone: ind.lucroLiquido < 0 ? 'neg' : undefined },
          { label: 'Carga tributária', value: pct(ind.cargaTributaria, 1), hint: `${brl0(ind.tributos)} da receita bruta` },
          { label: 'Ponto de equilíbrio', value: ind.pontoEquilibrioMensal === null ? '—' : `${brl0(ind.pontoEquilibrioMensal)}/mês`, hint: ind.pontoEquilibrioMensal === null ? 'a venda não cobre nem o custo' : `a média atual é ${brl0(ind.receitaLiquidaMediaMensal)}`, title: 'Receita líquida que paga os custos e as despesas, sem lucro nem prejuízo.' },
          ind.meta && { label: `Meta de ${year}`, value: pct(ind.metaPercentual, 1), hint: `de ${brl0(ind.meta)}` },
        ]}
        />
        <p className="text-sm text-ink-2 print:hidden">Nesta tela as margens são sobre a receita líquida, como manda a DRE. No Início e na Análise, são sobre o faturamento.</p>
      </div>

      <section className="space-y-3">
        <div className="flex flex-wrap items-center gap-x-5 gap-y-3 print:hidden">
          <Segmented label="Forma de ver" value={view} onChange={setView} items={VIEWS} />
          <label className="flex items-center gap-2 text-sm">AV% sobre a
            <Select compact value={avBase} onChange={(e) => setAvBase(e.target.value)}><option value="receita_bruta">receita bruta</option><option value="receita_liquida">receita líquida</option></Select>
          </label>
          <Toggle checked={hideZero} onChange={setHideZero} label="Esconder linhas zeradas" />
          <Button size="sm" variant="ghost" className="sm:ml-auto" onClick={() => setCollapsed(allCollapsed ? {} : Object.fromEntries(groups.map((g) => [g, true])))}>{allCollapsed ? 'Abrir todas as linhas' : 'Fechar todas as linhas'}</Button>
        </div>
        {view === 'comparativo' && !data.anterior.tem_dados && <Alert>Não há lançamentos em {year - 1}: a coluna do ano anterior fica vazia.</Alert>}
        <SheetFrame maxHeight="82vh" className="print:rounded-none">
          <table className={cx('sheet', columns.length > 9 && 'dense')} style={{ minWidth: 390 + columns.length * 112 }}>
            <thead className="sticky top-0 z-[3]">
              <tr>
                <th className="text-left sticky-col min-w-[250px] sm:min-w-[380px]">Conta</th>
                {columns.map((c) => {
                  const month = view === 'mensal' && /^m\d+$/.test(c.key) ? `${year}-${String(Number(c.key.slice(1)) + 1).padStart(2, '0')}` : null;
                  return <th key={c.key} className={cx('text-right min-w-[104px]', c.emphasis && '!text-ink', c.muted && '!text-ink-3')}>{month ? <Link to={`/resultado/meses/${month}`} className="hover:underline underline-offset-4" title="Abrir o mês">{c.label}</Link> : c.label}</th>;
                })}
              </tr>
            </thead>
            <tbody>
              {visible.map((l) => (
                <tr key={l.id}>
                  <td className={cx('cell sticky-col', ROW[l.kind])}>
                    <div className={cx('flex items-center gap-1.5', l.kind === 'item' && 'pl-4 sm:pl-6')}>
                      {l.kind === 'group'
                        ? <button type="button" className="w-6 h-6 -ml-1 inline-flex items-center justify-center rounded-[4px] hover:bg-surface-3 print:hidden" onClick={() => setCollapsed((x) => ({ ...x, [l.id]: !x[l.id] }))} aria-expanded={!collapsed[l.id]} aria-label={`${collapsed[l.id] ? 'Abrir' : 'Fechar'} ${l.label}`}>{collapsed[l.id] ? <ChevronRight size={15} /> : <ChevronDown size={15} />}</button>
                        : <span className="w-5 shrink-0 print:hidden" />}
                      <span className="num text-xs w-8 shrink-0 opacity-75">{l.code}</span>
                      {accountLines.has(l.id) ? <button type="button" className="text-left underline decoration-line-strong underline-offset-4 hover:decoration-ink py-1" title="Ver as contas desta linha" onClick={() => setDrill(l)}>{l.label}</button> : <span className="py-1">{l.label}</span>}
                    </div>
                  </td>
                  {columns.map((c) => {
                    const v = c.value(l);
                    const bad = (l.kind === 'result' || l.kind === 'subtotal') && c.kind === 'valor' && v < -0.005;
                    return <td key={c.key} className={cx('cell text-right num whitespace-nowrap', ROW[l.kind], c.muted && '!text-ink-3', bad && '!text-neg', c.kind === 'pct' && '!font-normal')}>{c.kind === 'pct' ? accPct(v) : acc(v)}</td>;
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </SheetFrame>
        <p className="text-sm text-ink-2 max-w-[100ch]">
          Entre parênteses, o que reduz o resultado. AV% é o peso da linha sobre a {avBase === 'receita_liquida' ? 'receita líquida' : 'receita bruta'}{view === 'comparativo' ? '; AH% é a variação sobre o ano anterior' : ''}. <span className="print:hidden">Clique no nome sublinhado de uma linha para ver as contas que a formam{view === 'mensal' ? ' e no mês para abrir os lançamentos' : ''}.</span>
        </p>
      </section>

      <div className="print:hidden"><DreCharts lineById={lineById} byId={byId} monthsWithData={monthsWithData} year={year} /></div>

      <Section title="Notas explicativas" className="print:break-inside-avoid">
        <ol className="list-decimal pl-5 space-y-1.5 text-ink-2 max-w-[95ch] print:max-w-none">
          <li>Estrutura do art. 187 da Lei 6.404/76 e do CPC 26. Cada mês vem dos totais digitados ou importados de arquivo ou, quando não há, da soma das contas do Caixa que pertencem a ele, pagas ou não ({plural(conf.meses_lancados, 'mês', 'meses')} de {year}).</li>
          <li>Deduções da receita bruta: {lineById.ded_icms.label.replace(' sobre vendas', '')}, DIFAL, PIS, COFINS, ISS e FUST/FUNTTEL.</li>
          <li>IRPJ, com o adicional, e CSLL são provisão sobre o lucro e aparecem depois do resultado antes dos tributos, não como dedução da receita.</li>
          <li>As despesas são separadas por natureza: as contas do Caixa, pela categoria; as do balancete, pelo nome da conta. Juros, tarifas bancárias, IOF, taxas de cartão e seguro de empréstimo vão para o resultado financeiro.{conf.despesas_detalhadas_percentual !== null && conf.despesas_detalhadas_percentual < 100 && ` ${pct(100 - conf.despesas_detalhadas_percentual, 0)} das despesas vieram sem conta e estão na linha “sem detalhamento”.`}</li>
          <li>Parcelas de empréstimo e outras saídas de capital, {brl(conf.saidas_capital)} no ano, mexem no caixa, mas não no resultado.</li>
          <li>Conferência: o lucro líquido desta DRE é {brl(conf.lucro_dre)}; o dos lançamentos, {brl(conf.lucro_lancamentos)}.</li>
        </ol>
      </Section>
      {drill && <AccountsModal line={drill} accounts={data.atual.accounts} year={year} onClose={() => setDrill(null)} />}
    </div>
  );
};

const DrePage = () => {
  const { companyId } = useSession();
  const [year, setYear] = useYear();
  const { data, error, reload } = useLoad('/reports/dre/completa', { companyId, year });
  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3 print:hidden"><p className="text-ink-2">Do faturamento ao lucro líquido, linha por linha.</p><YearPicker year={year} onChange={setYear} /></div>
      {error && !data ? <LoadError onRetry={reload}>{error}</LoadError> : !data ? <Loading label="Montando a DRE…" />
        : data.atual.conferencia.meses_lancados === 0 ? <EmptyState title={`Nenhum mês lançado em ${year}`} description="A DRE se monta sozinha com os lançamentos de cada mês." action={<><ButtonLink to="/resultado/meses" variant="primary">Lançar um mês</ButtonLink><ButtonLink to="/resultado/meses?importar=balancete">Importar arquivo</ButtonLink></>} />
          : <Statement key={`${companyId}-${year}`} data={data} year={year} />}
    </div>
  );
};

export default DrePage;
