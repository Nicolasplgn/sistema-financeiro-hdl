// Uma conta aberta para mudar ou excluir, sozinha ou com as próximas da série.
import React, { useState } from 'react';
import { CalendarCheck, Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import http, { errorMessage } from '../../services/http';
import { Alert, Button, Drawer, Toggle } from '../../components/ui';
import { useConfirm } from '../../components/ui/useConfirm';
import { brl, money, toNumber } from '../../utils/format';
import { dayText } from '../../utils/dates';
import BillFields from './BillFields';
import { problemOf } from './billForm';

const formOf = (bill) => ({
  type: bill.type, description: bill.description, category_id: String(bill.category_id ?? ''), partner_name: bill.partner ?? '', bank_account_id: String(bill.bank_account_id ?? ''),
  due_date: bill.due_date, competence: bill.competence, ownMonth: true, amount: money(bill.amount), kind: 'once', count: '', notes: bill.notes ?? '',
});

const BillDrawer = ({ bill, onClose, onChanged, onUnpay, onPayOther }) => {
  const initial = formOf(bill);
  const [form, setForm] = useState(initial);
  const [problem, setProblem] = useState(null);
  const [next, setNext] = useState(false);
  const [busy, setBusy] = useState(false);
  const [confirm, confirmDialog] = useConfirm();
  const paid = Boolean(bill.paid_date);
  const monthly = bill.repeats === 'MONTHLY';
  const hasNext = bill.repeats && (monthly || bill.installment < bill.installments);

  const save = async (e) => {
    e.preventDefault();
    const wrong = problemOf(form);
    if (wrong) { setProblem(wrong); return; }
    // Só o que mudou: numa conta paga, valor, vencimento e banco nem vão no pedido.
    const patch = {};
    for (const key of ['description', 'category_id', 'partner_name', 'bank_account_id', 'due_date', 'competence', 'notes']) if (form[key] !== initial[key]) patch[key] = form[key] === '' && key === 'bank_account_id' ? null : form[key];
    if (Math.abs(toNumber(form.amount) - bill.amount) > 0.004) patch.amount = toNumber(form.amount);
    if (Object.keys(patch).length === 0) { onClose(); return; }
    setBusy(true);
    try {
      await http.put(`/bills/${bill.id}`, { ...patch, scope: next ? 'next' : 'one' });
      toast.success(`${next ? 'Esta e as próximas contas foram alteradas' : 'Conta alterada'}: ${form.description}.`);
      onChanged();
      onClose();
    } catch (err) { toast.error(errorMessage(err)); setBusy(false); }
  };

  const remove = async () => {
    const what = next ? `Apaga esta conta e as próximas ainda não pagas.${monthly ? ' Ela deixa de se repetir.' : ''} As já pagas continuam no extrato.` : `Apaga a conta de ${brl(bill.amount)} com vencimento em ${dayText(bill.due_date, { year: true })}.${hasNext ? ' As próximas continuam.' : ''}`;
    if (!await confirm({ title: `Excluir ${bill.description}?`, description: what, confirmLabel: next ? 'Excluir esta e as próximas' : 'Excluir conta', danger: true })) return;
    try {
      await http.delete(`/bills/${bill.id}`, { params: { scope: next ? 'next' : 'one' } });
      toast.success(`${next ? 'Esta e as próximas contas foram excluídas' : 'Conta excluída'}: ${bill.description}.`);
      onChanged();
      onClose();
    } catch (err) { toast.error(errorMessage(err)); }
  };

  return (
    <Drawer
      open onClose={onClose} title={bill.description}
      description={[bill.type === 'REVENUE' ? 'A receber' : 'A pagar', monthly ? 'todo mês' : bill.installments && `parcela ${bill.installment} de ${bill.installments}`].filter(Boolean).join(', ')}
      footer={<>{!paid && <Button variant="danger-ghost" icon={Trash2} className="mr-auto" onClick={remove}>Excluir</Button>}<Button onClick={onClose}>Cancelar</Button><Button variant="primary" type="submit" form="editar-conta" loading={busy}>Salvar</Button></>}
    >
      {confirmDialog}
      <form id="editar-conta" noValidate onSubmit={save} className="space-y-5">
        {paid && <Alert tone="success" action={<Button size="sm" onClick={() => { onUnpay(bill); onClose(); }}>Desfazer</Button>}>{bill.type === 'REVENUE' ? 'Recebida' : 'Paga'} em {dayText(bill.paid_date, { year: true })}: {brl(bill.paid_amount)}{bill.bank ? `, ${bill.bank}` : ''}.</Alert>}
        {!paid && <Button icon={CalendarCheck} onClick={() => onPayOther(bill)}>{bill.type === 'REVENUE' ? 'Recebi outro valor ou em outro dia' : 'Paguei outro valor ou em outro dia'}</Button>}
        <BillFields form={form} onChange={(f) => { setForm(f); setProblem(null); }} problem={problem} locked={paid} />
        {hasNext && <Toggle checked={next} onChange={setNext} label={monthly ? 'Valer também para os próximos meses' : 'Valer também para as próximas parcelas'} description="As que já foram pagas não mudam." />}
      </form>
    </Drawer>
  );
};

export default BillDrawer;
