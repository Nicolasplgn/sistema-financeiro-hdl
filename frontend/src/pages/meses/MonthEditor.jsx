// Um mês aberto: valores para digitar, o resumo que se atualiza junto e o
// detalhamento por conta. Nada é gravado até clicar em Salvar.
import React, { useEffect, useMemo, useState } from 'react';
import { useBlocker } from 'react-router-dom';
import { Copy, EllipsisVertical, Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import http, { errorMessage } from '../../services/http';
import { useLoad } from '../../hooks/useLoad';
import { useSession } from '../../app/SessionContext';
import { Alert, Badge, Button, Field, IconButton, Loading, LoadError, Section, SheetLegend, Textarea } from '../../components/ui';
import Menu, { MenuItem } from '../../components/ui/Menu';
import { useConfirm } from '../../components/ui/useConfirm';
import { CalcCell, NumberCell, SheetFrame } from '../../components/ui/sheet';
import { Swatch } from '../../components/money';
import { brl, brl0, monthName, plural, shiftMonth } from '../../utils/format';
import MonthFromBills from './MonthFromBills';
import MonthHeader from './MonthHeader';
import MonthSummary from './MonthSummary';
import { COSTS, OUTSIDE, REVENUES, TAXES, totalsOf, valuesOf } from './fields';
import DetailsTable from './DetailsTable';
import CloneModal from './CloneModal';

const keyed = (details = []) => details.map((d, i) => ({ ...d, _key: String(d.id ?? i) }));

/** Este mês tem contas no Caixa, mas o que vale é o digitado (ou nada ainda): diz isso, para ninguém achar que falta ou sobra. */
const BillsNotice = ({ bills, month, exists, seed, companyId, onChanged }) => {
  if (bills.qtd === 0) return null;
  const count = plural(bills.qtd, 'conta', 'contas');
  const start = async () => {
    try { await http.put('/bills/from', { companyId, month }); toast.success(`O resultado soma as contas do Caixa desde ${monthName(month)}.`); onChanged(); } catch (e) { toast.error(errorMessage(e)); }
  };
  if (seed) return <Alert>Ao salvar, {monthName(month)} passa a usar estes totais no lugar da soma de {count}. As contas continuam no Caixa, mas a DRE deixa de separar as despesas do mês por categoria.</Alert>;
  if (exists) return <Alert>Vale o que está digitado aqui. Este mês também tem {count} no Caixa ({brl(bills.entradas)} de entradas e {brl(bills.saidas)} de saídas), que não somam de novo.</Alert>;
  if (bills.soma === 'antes') return <Alert title={`${count} do Caixa ${bills.qtd === 1 ? 'é' : 'são'} de ${monthName(month)}`} action={<Button size="sm" onClick={start}>Somar desde {monthName(month, { year: false })}</Button>}>O resultado só soma as contas desde {monthName(bills.desde)}. Para este mês, digite os totais ou comece a somar mais cedo.</Alert>;
  if (bills.soma === 'futuro') return <Alert>Já há {count} no Caixa para este mês. Quando ele chegar, o resultado se monta sozinho.</Alert>;
  return null;
};

const Form = ({ entry, seed, bills, onCancelSeed, previous, month, companyId, regime, categories, partners, situacao, onSaved, onGo }) => {
  const [values, setValues] = useState(() => valuesOf(entry ?? seed));
  const [notes, setNotes] = useState(entry?.notes || '');
  const [details, setDetails] = useState(() => keyed(entry?.details));
  const [dirty, setDirty] = useState(Boolean(seed));
  const [detailsDirty, setDetailsDirty] = useState(false);
  const [saving, setSaving] = useState(false);
  const [allTaxes, setAllTaxes] = useState(false);
  const [open, setOpen] = useState(null); // 'copiar'
  const [confirm, confirmDialog] = useConfirm();
  const exists = Boolean(entry);
  const name = monthName(month);
  const totals = useMemo(() => totalsOf(values), [values]);
  const before = useMemo(() => (previous ? valuesOf(previous) : null), [previous]);
  const previousName = monthName(shiftMonth(month, -1), { year: false });

  // Sair com mudança não salva: pergunta antes, inclusive ao fechar a aba.
  const blocker = useBlocker(({ currentLocation, nextLocation }) => dirty && currentLocation.pathname !== nextLocation.pathname);
  useEffect(() => {
    if (blocker.state !== 'blocked') return;
    confirm({ title: 'Sair sem salvar?', description: `As mudanças de ${name} serão perdidas.`, confirmLabel: 'Sair sem salvar', cancelLabel: 'Continuar aqui', danger: true })
      .then((leave) => (leave ? blocker.proceed() : blocker.reset()));
  }, [blocker, confirm, name]);
  useEffect(() => {
    if (!dirty) return undefined;
    const warn = (e) => { e.preventDefault(); };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [dirty]);

  const set = (key, v) => { setValues((old) => ({ ...old, [key]: v })); setDirty(true); };
  const undo = () => { if (seed) { onCancelSeed(); return; } setValues(valuesOf(entry)); setNotes(entry?.notes || ''); setDetails(keyed(entry?.details)); setDirty(false); setDetailsDirty(false); };

  const save = async () => {
    setSaving(true);
    try {
      // `confirm`: a pessoa já escolheu digitar os totais no lugar da soma das contas.
      const body = { companyId, month, values, notes, confirm: Boolean(seed) };
      if (detailsDirty) body.details = details.map(({ type, category_id, partner_id, description, amount }) => ({ type, category_id, partner_id, description, amount }));
      await http.put('/entries', body);
      setDirty(false);
      setDetailsDirty(false);
      toast.success(`${monthName(month, { capital: true })} salvo. Sobra da operação: ${brl0(totals.operacao)}.`);
      onSaved();
    } catch (e) { toast.error(errorMessage(e, 'Não foi possível salvar o mês.')); } finally { setSaving(false); }
  };

  const remove = async () => {
    if (!await confirm({ title: `Excluir ${name}?`, description: `Apaga os valores digitados e o detalhamento do mês. ${bills.qtd > 0 ? 'Ele volta a ser a soma das contas do Caixa.' : 'A DRE e a Análise deixam de contar com ele.'}`, confirmLabel: 'Excluir mês', danger: true })) return;
    try {
      await http.delete('/entries', { params: { companyId, month } });
      setDirty(false);
      toast.success(`${monthName(month, { capital: true })} excluído.`);
      onSaved();
    } catch (e) { toast.error(errorMessage(e)); }
  };

  const taxes = TAXES.filter((t) => !t.rare || allTaxes || values[t.key] > 0 || before?.[t.key] > 0);
  const row = (f, label = f.label) => (
    <tr key={f.key}>
      <td className="cell !whitespace-normal"><span className="block py-1.5">{label}{f.hint && <span className="block text-xs text-ink-2">{f.hint}</span>}</span></td>
      <NumberCell value={values[f.key]} label={label} min={0} onCommit={(v) => set(f.key, v)} />
      <CalcCell className="hidden sm:table-cell" value={before ? before[f.key] : null} />
    </tr>
  );
  const group = (nature, label) => <tr className="group"><td colSpan={3}><span className="inline-flex items-center gap-2"><Swatch nature={nature} />{label}</span></td></tr>;
  const totalRow = (label, key) => (
    <tr className="total"><td className="cell">{label}</td><td className="cell text-right num">{brl(totals[key])}</td><td className="cell text-right num font-normal hidden sm:table-cell">{before ? brl(totalsOf(before)[key]) : '—'}</td></tr>
  );

  return (
    <div className="space-y-8">
      {confirmDialog}
      <MonthHeader month={month} onGo={onGo} badge={exists ? <Badge tone="pos">Lançado</Badge> : situacao === 'futuro' ? <Badge>Ainda não chegou</Badge> : <Badge tone="warn">{seed ? 'Digitando os totais' : 'Falta lançar'}</Badge>}>
        <div className="ml-auto flex items-center gap-2">
          <Button variant="primary" loading={saving} disabled={!dirty} onClick={save}>Salvar {monthName(month, { year: false })}</Button>
          {exists && (
            <Menu align="right" trigger={({ toggle, props }) => <IconButton variant="secondary" icon={EllipsisVertical} label="Mais opções do mês" onClick={toggle} {...props} />}>
              {(close) => (
                <>
                  <MenuItem icon={Copy} onClick={() => { close(); setOpen('copiar'); }}>Copiar para outro mês</MenuItem>
                  <MenuItem icon={Trash2} onClick={() => { close(); remove(); }}>Excluir o mês</MenuItem>
                </>
              )}
            </Menu>
          )}
        </div>
      </MonthHeader>
      <BillsNotice bills={bills} month={month} exists={exists} seed={Boolean(seed)} companyId={companyId} onChanged={onSaved} />

      <div className="grid gap-8 lg:grid-cols-[minmax(0,1.15fr)_minmax(0,1fr)] items-start">
        <div className="space-y-3">
          <SheetLegend />
          <SheetFrame>
            <table className="sheet">
              <thead><tr><th className="text-left">Total do mês</th><th className="text-right w-[150px] sm:w-[170px]">Valor em R$</th><th className="text-right w-[150px] hidden sm:table-cell">{previousName}</th></tr></thead>
              <tbody>
                {group('revenue', 'O que a empresa vendeu')}
                {REVENUES.map((f) => row(f))}
                {totalRow('Faturamento', 'faturamento')}
                {group('tax', 'Impostos')}
                {taxes.map((f) => row(f, regime === 'SIMPLES' && f.simples ? f.simples : f.label))}
                {taxes.length < TAXES.length && <tr><td colSpan={3} className="cell"><button type="button" className="text-sm font-semibold underline underline-offset-4" onClick={() => setAllTaxes(true)}>Mostrar DIFAL, adicional de IRPJ, FUST e FUNTTEL</button></td></tr>}
                {totalRow('Total de impostos', 'impostos')}
                {group('cost', 'Compras e despesas')}
                {COSTS.map((f) => row(f))}
                {totalRow(totals.operacao >= 0 ? 'Sobrou na operação' : 'Faltou na operação', 'operacao')}
                {group('revenue', 'Fora da operação')}
                {OUTSIDE.map((f) => row(f))}
                {totalRow('Lucro líquido', 'lucro_liquido')}
              </tbody>
            </table>
          </SheetFrame>
          <Field label="Observações" className="pt-3"><Textarea value={notes} onChange={(e) => { setNotes(e.target.value); setDirty(true); }} placeholder="O que explica este mês: uma compra grande, um cliente novo, um atraso." /></Field>
        </div>
        <MonthSummary totals={totals} />
      </div>

      <DetailsTable details={details} categories={categories} partners={partners} onChange={(d) => { setDetails(d); setDirty(true); setDetailsDirty(true); }} />
      {/* Embaixo de tudo e grudada no fim da tela: em cima, empurraria a tabela no meio da digitação. */}
      {dirty && (
        <div role="status" className="pop sticky bottom-3 sm:bottom-5 z-20 flex flex-wrap items-center gap-x-6 gap-y-3 rounded-[10px] bg-ink text-canvas px-5 py-3 shadow-pop">
          <p className="flex-1 min-w-[200px] font-semibold">Há mudanças em {name} que ainda não foram salvas</p>
          <div className="flex gap-2"><Button onClick={undo} className="!bg-transparent !text-canvas !border-current">Desfazer</Button><Button onClick={save} loading={saving} className="!bg-canvas !text-ink !border-transparent">Salvar</Button></div>
        </div>
      )}
      <CloneModal key={`copiar-${open === 'copiar'}`} open={open === 'copiar'} month={month} companyId={companyId} onClose={() => setOpen(null)} onDone={(target) => { setOpen(null); onSaved(); onGo(target); }} />
    </div>
  );
};

/** Junta o mês, o anterior (para comparar) e os cadastros de apoio. */
const MonthEditor = ({ month, situacao, version, onSaved, onGo }) => {
  const { companyId, company } = useSession();
  const [typing, setTyping] = useState(null); // mês em que a pessoa escolheu digitar por cima da soma das contas
  const entry = useLoad('/entries', { companyId, month, v: version });
  const previous = useLoad('/entries', { companyId, month: shiftMonth(month, -1), v: version });
  const bills = useLoad('/bills/month', { companyId, month, v: version });
  const categories = useLoad('/categories');
  const partners = useLoad('/partners', { companyId });
  const error = entry.error || bills.error || categories.error || partners.error;
  if (error) return <LoadError onRetry={() => { entry.reload(); bills.reload(); categories.reload(); partners.reload(); }}>{error}</LoadError>;
  if (entry.loading || previous.loading || !bills.data || !categories.data || !partners.data) return <Loading label={`Abrindo ${monthName(month)}…`} />;
  const summed = !entry.data && bills.data.soma === 'sim' && bills.data.valores;
  if (summed && typing !== month) return <MonthFromBills month={month} bills={bills.data} regime={company?.tax_regime} onGo={onGo} onType={() => setTyping(month)} />;
  return (
    <Section>
      <Form
        key={`${companyId}-${month}-${version}-${entry.data?.updated_at ?? 'novo'}`}
        entry={entry.data} seed={summed || null} bills={bills.data} onCancelSeed={() => setTyping(null)} previous={previous.data} month={month} companyId={companyId} regime={company?.tax_regime}
        categories={categories.data} partners={partners.data} situacao={situacao} onSaved={onSaved} onGo={onGo}
      />
    </Section>
  );
};

export default MonthEditor;
