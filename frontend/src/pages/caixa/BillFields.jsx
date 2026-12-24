// Campos de uma conta, um embaixo do outro: usados para editar e, no celular, para criar.
import React from 'react';
import { Field, Input, Segmented, Select, Textarea } from '../../components/ui';
import { currentMonth, monthName, shiftMonth, toNumber, money } from '../../utils/format';
import { useCaixa, useCategoryGroups } from './useCaixa';
import { withDue } from './billForm';

/** 1º mês da lista: um ano atrás; último: um ano à frente. O mês escolhido entra sempre. */
const monthOptions = (chosen) => {
  const list = Array.from({ length: 25 }, (_, i) => shiftMonth(currentMonth(), i - 12));
  return chosen && !list.includes(chosen) ? [chosen, ...list].sort() : list;
};

export const MonthSelect = ({ value, onChange, className, compact, ...props }) => (
  <Select compact={compact} className={className} value={value} onChange={(e) => onChange(e.target.value)} {...props}>
    {monthOptions(value).map((m) => <option key={m} value={m}>{monthName(m)}</option>)}
  </Select>
);

export const CategoryOptions = ({ type }) => {
  const { categories, lines } = useCaixa();
  const groups = useCategoryGroups(categories, lines, type);
  return groups.map((g) => <optgroup key={g.label} label={g.label}>{g.items.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</optgroup>);
};

export const PartnerOptions = ({ id, type }) => {
  const { partners } = useCaixa();
  return <datalist id={id}>{partners.filter((p) => (type === 'REVENUE' ? p.type !== 'SUPPLIER' : p.type !== 'CLIENT')).map((p) => <option key={p.id} value={p.name} />)}</datalist>;
};

const BillFields = ({ form, onChange, problem, isNew = false, locked = false }) => {
  const { banks } = useCaixa();
  const set = (patch) => onChange({ ...form, ...patch });
  const error = (field) => (problem?.field === field ? problem.message : undefined);
  const active = banks.filter((b) => b.is_active || String(b.id) === String(form.bank_account_id));
  const income = form.type === 'REVENUE';
  return (
    <div className="space-y-4">
      {isNew && <Segmented label="Tipo da conta" value={form.type} onChange={(type) => set({ type, category_id: '' })} items={[{ id: 'EXPENSE', label: 'A pagar' }, { id: 'REVENUE', label: 'A receber' }]} />}
      <Field label="Descrição" error={error('description')}><Input maxLength={160} value={form.description} onChange={(e) => set({ description: e.target.value })} placeholder={income ? 'Pedido 1042' : 'Energia elétrica'} /></Field>
      <div className="grid sm:grid-cols-2 gap-4">
        <Field label={form.kind === 'installments' && isNew ? 'Valor total' : 'Valor'} error={error('amount')} hint={locked ? 'Já foi paga: desfaça o pagamento para mudar.' : undefined}>
          <Input prefix="R$" inputMode="decimal" disabled={locked} value={form.amount} onChange={(e) => set({ amount: e.target.value })} onBlur={() => toNumber(form.amount) > 0 && set({ amount: money(toNumber(form.amount)) })} placeholder="0,00" />
        </Field>
        <Field label={form.kind === 'installments' && isNew ? 'Vencimento da 1ª parcela' : 'Vencimento'} error={error('due_date')}><Input type="date" disabled={locked} value={form.due_date} onChange={(e) => onChange(withDue(form, e.target.value))} /></Field>
      </div>
      <Field label="Categoria" error={error('category_id')}>
        <Select value={form.category_id} onChange={(e) => set({ category_id: e.target.value })}><option value="">Escolher</option><CategoryOptions type={form.type} /></Select>
      </Field>
      <div className="grid sm:grid-cols-2 gap-4">
        <Field label={income ? 'Cliente (opcional)' : 'Fornecedor (opcional)'}><Input list="caixa-parceiros" maxLength={150} value={form.partner_name} onChange={(e) => set({ partner_name: e.target.value })} /></Field>
        <Field label="Banco"><Select disabled={locked} value={form.bank_account_id} onChange={(e) => set({ bank_account_id: e.target.value })}><option value="">Escolher ao pagar</option>{active.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}</Select></Field>
      </div>
      <PartnerOptions id="caixa-parceiros" type={form.type} />
      {isNew && (
        <Field label="Repete" error={error('count')}>
          <span className="flex flex-wrap items-center gap-3">
            <Select className="!w-auto" value={form.kind} onChange={(e) => set({ kind: e.target.value })}><option value="once">Uma vez</option><option value="installments">Em parcelas</option><option value="monthly">Todo mês</option></Select>
            {form.kind === 'installments' && <Input type="number" min={2} max={120} aria-label="Número de parcelas" className="!w-24" value={form.count} onChange={(e) => set({ count: e.target.value })} />}
          </span>
        </Field>
      )}
      <Field label="Entra no resultado de" hint={income ? 'O mês em que a venda foi feita, mesmo que receba depois.' : 'O mês a que o gasto pertence, mesmo que pague depois.'}>
        <MonthSelect value={form.competence} onChange={(competence) => set({ competence, ownMonth: true })} />
      </Field>
      {!isNew && <Field label="Observações"><Textarea maxLength={500} value={form.notes} onChange={(e) => set({ notes: e.target.value })} /></Field>}
    </div>
  );
};

export default BillFields;
