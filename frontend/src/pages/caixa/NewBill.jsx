// Conta nova: no computador, a última linha amarela da lista, como na planilha;
// no celular, uma janela com os mesmos campos.
import React, { useEffect, useRef, useState } from 'react';
import { toast } from 'sonner';
import http, { errorMessage } from '../../services/http';
import { Button, Modal } from '../../components/ui';
import { currentMonth, money, monthName, plural, toNumber } from '../../utils/format';
import { dayText, today } from '../../utils/dates';
import { useCaixa } from './useCaixa';
import BillFields, { CategoryOptions, MonthSelect, PartnerOptions } from './BillFields';
import { bodyOf, emptyBill, problemOf, withDue } from './billForm';

/** Guarda o que está sendo digitado e inclui. Devolve true se incluiu. */
const useNewBill = (type, onCreated) => {
  const { companyId, banks } = useCaixa();
  const active = banks.filter((b) => b.is_active);
  const start = (t) => ({ ...emptyBill(today(), t), bank_account_id: active.length === 1 ? String(active[0].id) : '' });
  const [form, setForm] = useState(() => start(type));
  const [problem, setProblem] = useState(null);
  const [busy, setBusy] = useState(false);
  const change = (next) => { setForm(next); setProblem(null); };

  const submit = async () => {
    if (busy) return { ok: false };
    const wrong = problemOf(form);
    if (wrong) { setProblem(wrong); return { ok: false, field: wrong.field }; }
    setBusy(true);
    try {
      const { data } = await http.post('/bills', bodyOf(form, companyId));
      const when = form.kind === 'once' ? `para ${dayText(form.due_date)}` : form.kind === 'monthly' ? 'todo mês' : `em ${plural(data.criadas, 'parcela', 'parcelas')}`;
      toast.success(`Conta incluída, ${when}: ${form.description.trim()}.${form.competence !== currentMonth() && form.kind === 'once' ? ` Entra no resultado de ${monthName(form.competence)}.` : ''}`);
      onCreated(form.due_date);
      // Quem lança várias seguidas costuma repetir tipo, vencimento e banco.
      setForm({ ...start(form.type), due_date: form.due_date, competence: form.competence, ownMonth: form.ownMonth, bank_account_id: form.bank_account_id });
      return { ok: true };
    } catch (e) { setProblem({ field: null, message: errorMessage(e) }); return { ok: false }; } finally { setBusy(false); }
  };
  return { form, change, problem, busy, submit };
};

export const NewBillRow = ({ type, focusKey, onCreated }) => {
  const { banks } = useCaixa();
  const { form, change, problem, busy, submit } = useNewBill(type, onCreated);
  const body = useRef(null);
  const set = (patch) => change({ ...form, ...patch });
  const focus = (field) => body.current?.querySelector(`[name="${field}"]`)?.focus();

  useEffect(() => { if (focusKey) { body.current?.scrollIntoView({ block: 'center' }); focus('description'); } }, [focusKey]);

  const send = async () => { const r = await submit(); focus(r.ok ? 'description' : r.field ?? 'description'); };
  const cell = (name) => ({ name, className: 'sheet-input', 'aria-invalid': problem?.field === name || undefined, onKeyDown: (e) => { if (e.key === 'Enter') { e.preventDefault(); send(); } } });
  const income = form.type === 'REVENUE';
  const bankOptions = <><option value="">Ao pagar</option>{banks.filter((b) => b.is_active).map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}</>;

  return (
    <tbody ref={body} className="hidden md:table-row-group">
      <tr>
        <td className="input"><input {...cell('due_date')} type="date" aria-label={form.kind === 'installments' ? 'Vencimento da primeira parcela' : 'Vencimento'} value={form.due_date} onChange={(e) => change(withDue(form, e.target.value))} /></td>
        <td className="input"><input {...cell('description')} maxLength={160} aria-label="Descrição" placeholder="Digite uma conta nova" value={form.description} onChange={(e) => set({ description: e.target.value })} /></td>
        <td className="input"><select {...cell('category_id')} aria-label="Categoria" value={form.category_id} onChange={(e) => set({ category_id: e.target.value })}><option value="">Categoria</option><CategoryOptions type={form.type} /></select></td>
        <td className="input hidden xl:table-cell"><select {...cell('bank_account_id')} aria-label="Banco" value={form.bank_account_id} onChange={(e) => set({ bank_account_id: e.target.value })}>{bankOptions}</select></td>
        <td className="input"><input {...cell('amount')} className="sheet-input right" inputMode="decimal" aria-label={form.kind === 'installments' ? 'Valor total' : 'Valor'} placeholder="0,00" value={form.amount} onChange={(e) => set({ amount: e.target.value })} onBlur={() => toNumber(form.amount) > 0 && set({ amount: money(toNumber(form.amount)) })} /></td>
        <td className="input !px-2 text-right"><Button size="sm" variant="primary" loading={busy} onClick={send}>Incluir</Button></td>
      </tr>
      <tr>
        <td colSpan={6} className="input !h-auto !shadow-none">
          <div className="flex flex-wrap items-center gap-x-5 gap-y-2 px-2.5 py-2 text-sm">
            <label className="flex items-center gap-2">Tipo
              <select className="h-8 rounded-[5px] border border-cell-line bg-surface px-2 font-semibold" value={form.type} onChange={(e) => set({ type: e.target.value, category_id: '' })}><option value="EXPENSE">A pagar</option><option value="REVENUE">A receber</option></select>
            </label>
            <label className="flex items-center gap-2">Repete
              <select className="h-8 rounded-[5px] border border-cell-line bg-surface px-2" value={form.kind} onChange={(e) => set({ kind: e.target.value })}><option value="once">Uma vez</option><option value="installments">Em parcelas</option><option value="monthly">Todo mês</option></select>
              {form.kind === 'installments' && <input {...cell('count')} type="number" min={2} max={120} aria-label="Número de parcelas" className="h-8 w-16 rounded-[5px] border border-cell-line bg-surface px-2 num" value={form.count} onChange={(e) => set({ count: e.target.value })} />}
            </label>
            <label className="flex items-center gap-2 xl:hidden">Banco
              <select className="h-8 rounded-[5px] border border-cell-line bg-surface px-2" value={form.bank_account_id} onChange={(e) => set({ bank_account_id: e.target.value })}>{bankOptions}</select>
            </label>
            <label className="flex items-center gap-2">{income ? 'Cliente' : 'Fornecedor'}
              <input {...cell('partner_name')} list="nova-parceiros" maxLength={150} placeholder="Opcional" className="h-8 w-44 rounded-[5px] border border-cell-line bg-surface px-2" value={form.partner_name} onChange={(e) => set({ partner_name: e.target.value })} />
            </label>
            <PartnerOptions id="nova-parceiros" type={form.type} />
            <label className="flex items-center gap-2" title={income ? 'O mês em que a venda foi feita' : 'O mês a que o gasto pertence'}>Entra no resultado de
              <MonthSelect className="!h-8 !w-auto !px-2 !text-sm !font-normal !border-cell-line !rounded-[5px]" value={form.competence} onChange={(competence) => set({ competence, ownMonth: true })} />
            </label>
          </div>
          {problem && <p role="alert" className="px-2.5 pb-2 text-sm font-semibold text-neg">{problem.message}</p>}
        </td>
      </tr>
    </tbody>
  );
};

export const NewBillModal = ({ type, onClose, onCreated }) => {
  const { form, change, problem, busy, submit } = useNewBill(type, onCreated);
  const save = async (e) => { e.preventDefault(); if ((await submit()).ok) onClose(); };
  return (
    <Modal open onClose={onClose} title="Conta nova" footer={<><Button onClick={onClose}>Cancelar</Button><Button variant="primary" type="submit" form="conta-nova" loading={busy}>Incluir</Button></>}>
      <form id="conta-nova" noValidate onSubmit={save}>
        <BillFields isNew form={form} onChange={change} problem={problem} />
        {problem && !problem.field && <p role="alert" className="mt-3 text-sm font-semibold text-neg">{problem.message}</p>}
      </form>
    </Modal>
  );
};
