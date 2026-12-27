// DRE: Demonstração do Resultado do Exercício (Lei 6.404/76, art. 187; CPC 26).
// Em cima, o período escolhido em linguagem simples; embaixo, a DRE completa do ano.
import React, { useEffect, useMemo, useState } from 'react';
import { flushSync } from 'react-dom';
import { AlertTriangle, CheckCircle2, ChevronDown, ChevronRight, FileSpreadsheet, Printer, Tag } from 'lucide-react';
import { Link, useSearchParams } from 'react-router-dom';
import { toast } from 'sonner';
import { useSession } from '../../app/SessionContext';
import { useLoad } from '../../hooks/useLoad';
import { useYear } from '../../hooks/useYear';
import { Alert, Button, ButtonLink, EmptyState, Figures, Loading, LoadError, Panel, Section, Segmented, Select, Toggle } from '../../components/ui';
import { SheetFrame } from '../../components/ui/sheet';
import TaxMultiples from '../../components/charts/TaxMultiples';
import RequestMonths from '../../components/RequestMonths';
import RunningNote from '../../components/RunningNote';
import YearPicker from '../../components/YearPicker';
import { cx } from '../../utils/cx';
import { brl, brl0, currentMonth, MONTHS_LONG, pct, plural, REGIME_LABEL } from '../../utils/format';
import { acc, accPct } from './accounting';
import AccountsModal from './AccountsModal';
import Cascade from './Cascade';
import DreCharts from './DreCharts';
import MonthBars from './MonthBars';
import PeriodPrint from './PeriodPrint';
import { buildColumns, indicators, VIEWS } from './dreModel';
import { comparisons, MODES, periodOf, totalsIn } from './period';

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

const Statement = ({ data, year, avBase, setAvBase, onPrint }) => {
  const [view, setView] = usePreference('rc_dre_view', 'mensal');
  const [hideZero, setHideZero] = useState(true);
  const [collapsed, setCollapsed] = useState({});
  const [drill, setDrill] = useState(null);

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
  const columns = buildColumns({ view, year, prevByLine, base: avBase, monthsWithData, baseTotal: byId[avBase], prevBaseTotal: prevByLine[avBase]?.total ?? 0 });
  const isZero = (l) => l.values.every((v) => Math.abs(v) < 0.005) && (view !== 'comparativo' || Math.abs(prevByLine[l.id]?.total ?? 0) < 0.005);
  const visible = lines.filter((l) => l.kind !== 'item' || (!collapsed[l.parent] && !(hideZero && isZero(l))));
  const groups = lines.filter((l) => l.kind === 'group').map((l) => l.id);
  const allCollapsed = groups.every((g) => collapsed[g]);
  const first = monthsWithData.indexOf(true);
  const last = monthsWithData.lastIndexOf(true);
  const period = first === last ? `${MONTHS_LONG[first]} de ${year}` : `${MONTHS_LONG[first]} a ${MONTHS_LONG[last]} de ${year}`;

  return (
    <div className="space-y-10 print:space-y-4">
      <Section title={`DRE completa de ${year}`} description={`${data.empresa.razao_social || data.empresa.nome}, CNPJ ${data.empresa.cnpj || 'não informado'}, ${REGIME_LABEL[data.empresa.regime] || data.empresa.regime}. De ${period}, em reais.`} actions={<Button icon={Printer} onClick={onPrint}>Imprimir esta tabela</Button>}>
        <div className="print:hidden"><Panel><Checks conf={conf} year={year} hasPrevious={data.anterior.tem_dados} /></Panel></div>
      </Section>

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
                  return <th key={c.key} className={cx('text-right min-w-[104px]', c.emphasis && '!text-ink', c.muted && '!text-ink-3')}>{month ? <Link to={`/dre/meses/${month}`} className="hover:underline underline-offset-4" title="Abrir o mês">{c.label}</Link> : c.label}</th>;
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
          Entre parênteses, o que reduz o resultado. AV% é o peso da linha sobre a {avBase === 'receita_liquida' ? 'receita líquida' : 'receita bruta'}{view === 'comparativo' ? '; AH% é quanto a linha cresceu ou encolheu sobre o ano anterior' : ''}. <span className="print:hidden">Clique no nome sublinhado de uma linha para ver as contas que a formam{view === 'mensal' ? ' e no mês para abrir os lançamentos' : ''}.</span>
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

const TAXES = [['ded_icms', null], ['ded_pis', 'PIS'], ['ded_cofins', 'COFINS'], ['ded_iss', 'ISS'], ['ded_difal', 'DIFAL'], ['ded_telecom', 'FUST e FUNTTEL'], ['irpj', 'IRPJ'], ['csll', 'CSLL']];

/** O período escolhido vive no endereço: o link que a pessoa manda abre no mesmo lugar. */
const usePeriod = (year, has) => {
  const [params, setParams] = useSearchParams();
  const mode = MODES.some((m) => m.id === params.get('ver')) ? params.get('ver') : 'mes';
  // Ano sem nada ainda: abre no mês que a contabilidade está fechando.
  const today = new Date();
  const last = has.includes(true) ? has.lastIndexOf(true) : year === today.getFullYear() ? Math.max(today.getMonth() - 1, 0) : 11;
  const size = mode === 'tri' ? 4 : 12;
  const asked = params.has('p') ? Number(params.get('p')) - 1 : NaN;
  const n = Number.isInteger(asked) && asked >= 0 && asked < size ? asked : mode === 'tri' ? Math.floor(last / 3) : last;
  const go = (nextMode, nextN) => setParams((old) => {
    old.set('ver', nextMode);
    if (nextMode === 'ano') old.delete('p'); else old.set('p', String(nextN + 1));
    return old;
  }, { replace: true });
  const setMode = (next) => {
    if (next === 'tri') go('tri', mode === 'mes' ? Math.floor(n / 3) : Math.floor(last / 3));
    else if (next === 'mes') { const inside = mode === 'tri' ? [2, 1, 0].map((x) => n * 3 + x).find((i) => has[i]) : last; go('mes', inside ?? (mode === 'tri' ? n * 3 : last)); } else go('ano');
  };
  return { period: periodOf(mode, n, year), go, setMode };
};

/** Despesas do mês e o preço de venda: a ponte entre a DRE e o extra Preços. */
const PriceBridge = ({ company, average }) => {
  const available = company.extras.precos || (company.can_manage && (!company.office_extras || company.office_extras.precos));
  if (!available || average <= 0) return null;
  return (
    <Panel className="flex flex-wrap items-center justify-between gap-x-8 gap-y-3">
      <p>As despesas da DRE dão <strong className="font-heavy num">{brl0(average)}</strong> por mês, na média do ano.</p>
      <ButtonLink to="/precos/dre" icon={Tag}>Meu preço paga isso?</ButtonLink>
    </Panel>
  );
};

const Dre = ({ data, year, setYear, company }) => {
  const [avBase, setAvBase] = usePreference('rc_dre_av', 'receita_bruta');
  const [drill, setDrill] = useState(null);
  const [exporting, setExporting] = useState(false);
  const [printing, setPrinting] = useState('periodo');
  const { lines, months, accounts } = data.atual;
  const has = months.map((m) => m.hasEntry);
  const { period, go, setMode } = usePeriod(year, has);
  const requests = useLoad(company.office_id ? '/requests' : null, { companyId: company.id });

  useEffect(() => {
    const back = () => setPrinting('periodo');
    window.addEventListener('afterprint', back);
    return () => window.removeEventListener('afterprint', back);
  }, []);
  const print = (what) => { flushSync(() => setPrinting(what)); window.print(); };
  const excel = async () => {
    setExporting(true);
    try { const { exportDreExcel } = await import('./dreExcel'); await exportDreExcel({ data, avBase }); } catch { toast.error('Não foi possível gerar o Excel.'); } finally { setExporting(false); }
  };

  const now = currentMonth();
  const keyOf = (i) => `${year}-${String(i + 1).padStart(2, '0')}`;
  const own = totalsIn(lines, period.idx);
  const ready = period.idx.filter((i) => has[i]);
  const compare = comparisons({ period, year, lines, prevLines: data.anterior.lines, has });
  const ind = indicators(own, has.map((h, i) => h && period.idx.includes(i)), period.mode === 'ano' ? data.meta_faturamento : null);
  const accountLines = new Set(accounts.filter((a) => period.idx.some((i) => Math.abs(a.values[i]) > 0.005)).map((a) => a.line));
  const net = lines.find((l) => l.id === 'lucro_liquido').values;
  const first = has.indexOf(true);
  // Falta o que já passou e está depois do primeiro mês com dados; antes dele a empresa ainda não usava o sistema.
  const missing = period.idx.filter((i) => !has[i] && keyOf(i) <= now && (period.mode === 'mes' || data.anterior.tem_dados || (first >= 0 && i > first && keyOf(i) < now)));
  const missingKeys = missing.map(keyOf);
  const taxes = TAXES.map(([id, label]) => {
    const l = lines.find((x) => x.id === id);
    return {
      id, label: label ?? l.label.replace(' sobre vendas', ''), total: Math.max(-period.idx.reduce((a, i) => a + l.values[i], 0), 0),
      values: has.map((h, i) => ({ mes: keyOf(i), value: Math.max(-l.values[i], 0), off: !period.idx.includes(i) })).filter((_, i) => has[i]),
    };
  }).filter((t) => t.values.some((v) => v.value > 0.005));
  const count = has.filter(Boolean).length;
  const average = count > 0 ? -lines.find((l) => l.id === 'despesas').total / count : 0;
  const cap = (t) => t.charAt(0).toUpperCase() + t.slice(1);
  const names = missing.map((i) => MONTHS_LONG[i]);
  const asking = <RequestMonths key={missingKeys.join()} company={company} months={missingKeys} requests={requests.data ?? []} onChanged={requests.reload} />;
  const options = period.mode === 'tri' ? [0, 1, 2, 3].map((q) => `${q + 1}º trimestre`) : MONTHS_LONG.map(cap);

  return (
    <div className="space-y-10 print:space-y-0">
      <div className="space-y-6 print:hidden">
        <div className="flex flex-wrap items-center gap-2">
          <Segmented label="Tamanho do período" items={MODES} value={period.mode} onChange={setMode} />
          {period.mode !== 'ano' && <Select compact aria-label={period.mode === 'tri' ? 'Trimestre' : 'Mês'} value={period.n} onChange={(e) => go(period.mode, Number(e.target.value))}>{options.map((o, i) => <option key={o} value={i}>{o}</option>)}</Select>}
          <YearPicker year={year} onChange={setYear} />
          <div className="flex gap-2 sm:ml-auto">
            <Button icon={FileSpreadsheet} loading={exporting} disabled={count === 0} onClick={excel}>Excel</Button>
            <Button icon={Printer} disabled={ready.length === 0} onClick={() => print('periodo')}>PDF</Button>
          </div>
        </div>
        <Panel>
          <h2 className="font-semibold mb-3">Lucro de cada mês de {year}</h2>
          <MonthBars
            months={net.map((v, i) => ({ value: has[i] ? v : null, future: keyOf(i) >= now }))}
            selected={period.idx}
            requested={(requests.data ?? []).filter((r) => r.mes.startsWith(String(year))).map((r) => Number(r.mes.slice(5)) - 1)}
            onPick={(i) => (period.mode === 'tri' ? go('tri', Math.floor(i / 3)) : go('mes', i))}
          />
        </Panel>
        <RunningNote months={months.filter((m, i) => m.parcial && period.idx.includes(i)).map((m) => keyOf(m.month - 1))} />
        {ready.length === 0 ? (
          <Panel className="!py-8">
            {missing.length === 0
              ? <><h2 className="text-lg font-heavy">{cap(period.name)} ainda não chegou</h2><p className="mt-1 text-ink-2">Escolha um mês com barra cheia para ver o resultado.</p></>
              : <><h2 className="text-lg font-heavy">{cap(period.name)} ainda não está pronto</h2><p className="mt-1 mb-4 text-ink-2">{company.can_write ? 'A DRE se monta com o balancete ou a DRE exportada do sistema contábil.' : (requests.data ?? []).some((r) => missingKeys.includes(r.mes)) ? 'A contabilidade já recebeu o pedido. Quando ela enviar, a DRE aparece aqui.' : 'Peça o mês e acompanhe por aqui. Quando a contabilidade enviar, a DRE aparece sozinha.'}</p>{asking}</>}
          </Panel>
        ) : (
          <>
            {missing.length > 0 && period.mode !== 'mes' && <Alert tone="warning" title={`${names.length === 1 ? 'Falta' : 'Faltam'} ${names.length === 1 ? names[0] : `${names.slice(0, -1).join(', ')} e ${names.at(-1)}`} neste período`}><p className="mb-3">Os valores abaixo somam só {ready.length === 1 ? 'o mês que está pronto' : `os ${ready.length} meses prontos`}.</p>{asking}</Alert>}
            <Section title={`${cap(period.inIt)}, ${ind.lucroLiquido >= 0 ? `sobraram ${brl0(ind.lucroLiquido)}` : `faltaram ${brl0(-ind.lucroLiquido)}`}`} description={ind.margemLiquida === null ? undefined : `De cada R$ 100 de receita líquida, ${ind.lucroLiquido >= 0 ? `ficaram ${brl(ind.margemLiquida)} de lucro` : `faltaram ${brl(-ind.margemLiquida)}`}.`}>
              <Cascade key={`${period.mode}`} lines={own} compare={compare} accountLines={accountLines} onAccounts={setDrill} />
            </Section>
            <Figures items={[
              { label: 'Margem bruta', value: pct(ind.margemBruta, 1), hint: `lucro bruto de ${brl0(ind.lucroBruto)}` },
              { label: 'Margem operacional', value: pct(ind.margemOperacional, 1), hint: `EBIT de ${brl0(ind.ebit)}`, tone: ind.ebit < 0 ? 'neg' : undefined },
              { label: 'Margem líquida', value: pct(ind.margemLiquida, 1), hint: `lucro de ${brl0(ind.lucroLiquido)}`, tone: ind.lucroLiquido < 0 ? 'neg' : undefined },
              { label: 'Carga tributária', value: pct(ind.cargaTributaria, 1), hint: `${brl0(ind.tributos)} da receita bruta` },
              { label: 'Ponto de equilíbrio', value: ind.pontoEquilibrioMensal === null ? '—' : `${brl0(ind.pontoEquilibrioMensal)}/mês`, hint: ind.pontoEquilibrioMensal === null ? 'a venda não cobre nem o custo' : `a receita líquida é ${brl0(ind.receitaLiquidaMediaMensal)}${ready.length > 1 ? ' por mês' : ''}`, title: 'Receita líquida que paga os custos e as despesas, sem lucro nem prejuízo.' },
              ind.meta && { label: `Meta de ${year}`, value: pct(ind.metaPercentual, 1), hint: `de ${brl0(ind.meta)}` },
            ]}
            />
            <Section title="Cada imposto, mês a mês" description={`Sobre a venda e sobre o lucro. Cada gráfico tem a sua escala${period.mode === 'ano' ? '' : '; em cinza, os meses fora do período'}.`}>
              {taxes.length > 0 ? <TaxMultiples taxes={taxes} inIt={period.inIt} /> : <p className="text-ink-2">Nenhum imposto lançado em {year}.</p>}
            </Section>
            <PriceBridge company={company} average={average} />
          </>
        )}
      </div>
      {count > 0 && (
        <>
          <div className={printing === 'periodo' ? 'print:hidden' : ''}><Statement data={data} year={year} avBase={avBase} setAvBase={setAvBase} onPrint={() => print('tabela')} /></div>
          <div className={printing === 'periodo' ? 'hidden print:block' : 'hidden'}><PeriodPrint company={{ ...data.empresa, office: company.office_name }} period={period} year={year} ready={ready} lines={own} compare={compare} /></div>
        </>
      )}
      {drill && <AccountsModal line={lines.find((l) => l.id === drill.id)} accounts={accounts} year={year} period={period} onClose={() => setDrill(null)} />}
    </div>
  );
};

const DrePage = () => {
  const { companyId, company } = useSession();
  const [year, setYear] = useYear();
  const { data, error, reload } = useLoad('/reports/dre/completa', { companyId, year });
  if (error && !data) return <LoadError onRetry={reload}>{error}</LoadError>;
  if (!data) return <Loading label="Montando a DRE…" />;
  if (data.atual.conferencia.meses_lancados === 0 && !company.office_id) {
    return (
      <div className="space-y-5">
        <YearPicker year={year} onChange={setYear} />
        <EmptyState
          title={`Nenhum mês de ${year} por aqui`}
          description="Envie o balancete ou a DRE que o sistema contábil exporta. O resultado se monta sozinho."
          action={company.can_write && <><ButtonLink to="/planilhas" variant="primary">Enviar balancete ou DRE</ButtonLink><ButtonLink to="/dre/meses">Digitar um mês</ButtonLink>{data.anterior.tem_dados && <Button onClick={() => setYear(year - 1)}>Ver {year - 1}</Button>}</>}
        />
      </div>
    );
  }
  return <Dre key={`${companyId}-${year}`} data={data} year={year} setYear={setYear} company={company} />;
};

export default DrePage;
