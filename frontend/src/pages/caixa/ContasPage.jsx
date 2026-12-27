// Contas a pagar e a receber: uma lista por vencimento, com a última linha para digitar.
import React, { useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { CalendarCheck, Plus, Repeat, Search } from 'lucide-react';
import { toast } from 'sonner';
import http, { errorMessage } from '../../services/http';
import { useLoad } from '../../hooks/useLoad';
import { Alert, Button, ButtonLink, CanEdit, IconButton, Input, LoadError, Loading, Segmented, SheetLegend } from '../../components/ui';
import { useReadOnly } from '../../components/ui/readOnly';
import { SheetFrame } from '../../components/ui/sheet';
import { CashAlert, CashFigures } from '../../components/cash/CashFigures';
import { cx } from '../../utils/cx';
import { brl, money, monthLabel, plural } from '../../utils/format';
import { addDays, daysBetween, dayNear, dayText } from '../../utils/dates';
import { useSession } from '../../app/SessionContext';
import { useCaixa } from './useCaixa';
import { NewBillModal, NewBillRow } from './NewBill';
import BillDrawer from './BillDrawer';
import PayModal from './PayModal';
import FromCostsModal from './FromCostsModal';

const WINDOW = 30;

/** O que dizer embaixo do vencimento, e em que tom. */
const situation = (bill, now) => {
  const income = bill.type === 'REVENUE';
  if (bill.paid_date) return { text: income ? 'Recebida hoje' : 'Paga hoje', tone: 'text-pos' };
  const days = daysBetween(now, bill.due_date);
  if (days < 0) return { text: `Atrasada ${plural(-days, 'dia', 'dias')}`, tone: 'text-neg font-semibold' };
  if (days === 0) return { text: 'Vence hoje', tone: 'text-warn font-semibold' };
  return { text: days === 1 ? 'Amanhã' : `Em ${plural(days, 'dia', 'dias')}`, tone: 'text-ink-2' };
};

const under = (bill) => [
  bill.partner,
  bill.repeats === 'MONTHLY' ? 'Todo mês' : bill.installments ? `${bill.partner ? 'parcela' : 'Parcela'} ${bill.installment} de ${bill.installments}` : null,
  bill.competence !== bill.due_date.slice(0, 7) ? `entra em ${monthLabel(bill.competence)}` : null,
].filter(Boolean).join(', ');

const BillRow = ({ bill, now, busy, onPay, onUnpay, onEdit, onPayOther }) => {
  const readOnly = useReadOnly();
  const s = situation(bill, now);
  const income = bill.type === 'REVENUE';
  const paid = Boolean(bill.paid_date);
  const detail = under(bill);
  const value = paid ? bill.paid_amount : bill.amount;
  const mainAction = paid
    ? <Button edits size="sm" variant="ghost" disabled={busy} aria-label={`Desfazer: ${bill.description}`} onClick={() => onUnpay(bill)}>Desfazer</Button>
    : <Button edits size="sm" disabled={busy} aria-label={`${income ? 'Recebi' : 'Paguei'}: ${bill.description}`} onClick={() => onPay(bill)}>{income ? 'Recebi' : 'Paguei'}</Button>;
  return (
    <tr>
      <td className="cell whitespace-nowrap"><span className="block py-1.5 num">{dayNear(bill.due_date, now)}<span className={cx('block text-xs', s.tone)}>{s.text}</span></span></td>
      <td className="cell">
        <button type="button" disabled={readOnly} className="block w-full py-1.5 text-left group" onClick={() => onEdit(bill)} title="Abrir a conta">
          <span className="group-enabled:group-hover:underline underline-offset-4">{bill.description}</span>
          {detail && <span className="block text-xs text-ink-2">{detail.charAt(0).toUpperCase() + detail.slice(1)}</span>}
          {bill.bank && <span className="block xl:hidden text-xs text-ink-2">{bill.bank}</span>}
        </button>
      </td>
      <td className="cell hidden md:table-cell">{bill.category}</td>
      <td className="cell hidden xl:table-cell">{bill.bank ?? <span className="text-ink-2">Ao pagar</span>}</td>
      <td className={cx('cell text-right num whitespace-nowrap font-semibold', income && 'text-pos')}>
        <span className="block pt-2 sm:pt-0">{income ? '+' : '−'} {money(value)}</span>
        <span className="block sm:hidden pt-1 pb-2 text-ink">{mainAction}</span>
      </td>
      <td className="cell !px-2 hidden sm:table-cell">
        <span className="flex items-center justify-end gap-1">
          {mainAction}
          {!paid && <IconButton edits size="sm" icon={CalendarCheck} label={`${income ? 'Recebi' : 'Paguei'} outro valor ou em outro dia: ${bill.description}`} onClick={() => onPayOther(bill)} />}
        </span>
      </td>
    </tr>
  );
};

const ContasPage = () => {
  const readOnly = useReadOnly();
  const { companyId, cash, banks, refresh } = useCaixa();
  const { company } = useSession();
  const [params, setParams] = useSearchParams();
  const [until, setUntil] = useState(() => addDays(cash.hoje, WINDOW));
  const { data, error, reload } = useLoad('/bills', { companyId, ...(until ? { until } : {}) });
  const [kept, setKept] = useState(null); // lista anterior, enquanto a janela de dias cresce
  if (data && data !== kept) setKept(data);
  const [filter, setFilter] = useState('ALL');
  const [query, setQuery] = useState('');
  // Só oferece trazer os custos de Preços quando há algum lá para trazer.
  const hasPricing = company.extras.precos;
  const { data: costs } = useLoad(!cash.tem_contas && hasPricing && !readOnly ? '/bills/from-costs' : null, { companyId });
  const [open, setOpen] = useState(null); // { kind: 'editar' | 'pagar', bill } ou { kind: 'nova' | 'custos' }
  const [busyId, setBusyId] = useState(null);
  const asked = params.get('nova');
  const [focusKey, setFocusKey] = useState(asked ? 1 : 0);
  const view = data ?? kept;

  const changed = () => { reload(); refresh(); };
  const undo = async (bill) => {
    setBusyId(bill.id);
    try { await http.post(`/bills/${bill.id}/unpay`); changed(); toast.success(`Voltou a ficar em aberto: ${bill.description}.`); } catch (e) { toast.error(errorMessage(e)); } finally { setBusyId(null); }
  };
  const paid = (bill, r, { amount }) => {
    setOpen(null);
    changed();
    toast.success(`Conta ${bill.type === 'REVENUE' ? 'recebida' : 'paga'}: ${bill.description}, ${brl(amount)}, ${r.banco}.${r.antes_do_saldo ? ` O saldo do banco não mudou: ele já era o de ${dayText(r.antes_do_saldo)}.` : ''}`, { action: { label: 'Desfazer', onClick: () => undo(bill) } });
  };
  const pay = async (bill) => {
    setBusyId(bill.id);
    try { paid(bill, (await http.post(`/bills/${bill.id}/pay`, {})).data, { amount: bill.amount }); } catch (e) {
      // Sem banco definido, a janela pergunta qual (ou leva a cadastrar o primeiro).
      if (['SEM_BANCO', 'ESCOLHER_BANCO'].includes(e.response?.data?.code)) setOpen({ kind: 'pagar', bill }); else toast.error(errorMessage(e));
    } finally { setBusyId(null); }
  };
  const created = (due) => { if (until && due > until) setUntil(due); changed(); };
  const newBill = () => { if (window.matchMedia('(min-width: 768px)').matches) setFocusKey((k) => k + 1); else setOpen({ kind: 'nova' }); };

  const shown = useMemo(() => {
    const q = query.trim().toLowerCase();
    return (view?.contas ?? []).filter((b) => (filter === 'ALL' || b.type === filter) && (!q || `${b.description} ${b.partner ?? ''} ${b.category ?? ''}`.toLowerCase().includes(q)));
  }, [view, filter, query]);
  const sum = (type) => shown.filter((b) => b.type === type && !b.paid_date).reduce((a, b) => a + Math.round(b.amount * 100), 0) / 100;

  if (error && !view) return <LoadError onRetry={reload}>{error}</LoadError>;
  if (!view) return <Loading label="Abrindo as contas…" />;
  const empty = !cash.tem_contas;
  const type = asked === 'entrada' ? 'REVENUE' : 'EXPENSE';

  return (
    <div className="space-y-5">
      {banks.length === 0 && !readOnly && (
        <Alert title="Comece pelo saldo dos bancos" action={<ButtonLink edits to="/caixa/bancos" size="sm" variant="primary">Cadastrar banco</ButtonLink>}>{empty ? 'Informe quanto há em cada banco hoje. Daí em diante, cada conta paga ou recebida atualiza o caixa.' : 'Sem ele não dá para dizer se o dinheiro vai dar para estas contas.'}</Alert>
      )}
      {banks.length > 0 && <div className="space-y-3"><CashFigures cash={cash} />{!empty && <CashAlert cash={cash} />}</div>}
      {empty && costs?.some((c) => !c.ja_tem) && (
        <Alert title="Seus custos de Preços podem virar contas mensais" action={<Button size="sm" icon={Repeat} onClick={() => setOpen({ kind: 'custos' })}>Conferir e trazer</Button>}>Aluguel, energia, folha e o que mais você já cadastrou lá. Você confere cada um antes.</Alert>
      )}

      <div className="flex flex-wrap items-center gap-x-3 sm:gap-x-4 gap-y-3">
        <Segmented label="O que mostrar" value={filter} onChange={setFilter} items={[{ id: 'ALL', label: 'Tudo' }, { id: 'EXPENSE', label: 'A pagar' }, { id: 'REVENUE', label: 'A receber' }]} />
        {view.contas.length > 8 && (
          <span className="relative flex-1 min-w-[150px] sm:flex-none"><Search size={16} aria-hidden="true" className="absolute left-3 top-1/2 -translate-y-1/2 text-ink-2" />
            <Input type="search" aria-label="Procurar conta" placeholder="Procurar conta" value={query} onChange={(e) => setQuery(e.target.value)} className="!h-10 sm:!w-[220px] !pl-9" /></span>
        )}
        <div className="ml-auto flex flex-wrap gap-2">
          {!empty && hasPricing && <Button edits icon={Repeat} className="hidden sm:inline-flex" onClick={() => setOpen({ kind: 'custos' })}>Trazer custos de Preços</Button>}
          <Button edits variant="primary" icon={Plus} onClick={newBill}>Conta nova</Button>
        </div>
      </div>

      <div className="space-y-2">
        <SheetFrame>
          <table className="sheet">
            <thead><tr><th className="text-left w-[104px] md:w-[136px]">Vence</th><th className="text-left">Descrição</th><th className="text-left w-[164px] xl:w-[190px] hidden md:table-cell">Categoria</th><th className="text-left w-[130px] hidden xl:table-cell">Banco</th><th className="text-right w-[112px] md:w-[124px] xl:w-[140px]">Valor</th><th className="w-[134px] hidden sm:table-cell"><span className="sr-only">Ação</span></th></tr></thead>
            <tbody>
              {shown.map((b) => <BillRow key={b.id} bill={b} now={view.hoje} busy={busyId === b.id} onPay={pay} onUnpay={undo} onEdit={(bill) => setOpen({ kind: 'editar', bill })} onPayOther={(bill) => setOpen({ kind: 'pagar', bill })} />)}
              {shown.length === 0 && <tr><td colSpan={6} className="cell text-ink-2"><span className="block py-3">{query || filter !== 'ALL' ? 'Nenhuma conta com esse filtro.' : until ? `Nada para pagar ou receber até ${dayText(until)}.` : 'Nenhuma conta em aberto.'}</span></td></tr>}
            </tbody>
            <CanEdit><NewBillRow type={type} focusKey={focusKey} onCreated={(due) => { if (asked) setParams({}, { replace: true }); setFilter('ALL'); setQuery(''); created(due); }} /></CanEdit>
          </table>
        </SheetFrame>
        <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-2 text-sm text-ink-2">
          <p className="num">{plural(shown.filter((b) => !b.paid_date).length, 'conta', 'contas')}{until ? ` até ${dayNear(until, view.hoje)}` : ''}: {brl(sum('EXPENSE'))} a pagar e {brl(sum('REVENUE'))} a receber.</p>
          <SheetLegend className="hidden md:flex" />
        </div>
      </div>
      {view.depois > 0 && until && <Button onClick={() => setUntil(null)}>Mostrar mais {plural(view.depois, 'conta', 'contas')} depois de {dayNear(until, view.hoje)}</Button>}
      {!until && <Button onClick={() => setUntil(addDays(view.hoje, WINDOW))}>Mostrar só os próximos {WINDOW} dias</Button>}

      {open?.kind === 'editar' && <BillDrawer key={open.bill.id} bill={open.bill} onClose={() => setOpen(null)} onChanged={changed} onUnpay={undo} onPayOther={(bill) => setOpen({ kind: 'pagar', bill })} />}
      {open?.kind === 'pagar' && <PayModal bill={open.bill} onClose={() => setOpen(null)} onPaid={paid} />}
      {open?.kind === 'nova' && <NewBillModal type={type} onClose={() => setOpen(null)} onCreated={created} />}
      {open?.kind === 'custos' && <FromCostsModal onClose={() => setOpen(null)} onDone={() => { setOpen(null); changed(); }} />}
    </div>
  );
};

export default ContasPage;
