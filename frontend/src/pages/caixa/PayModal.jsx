// Pagamento ou recebimento diferente do combinado: outro dia, outro valor, outro banco.
import React, { useState } from 'react';
import http, { errorMessage } from '../../services/http';
import { Alert, Button, ButtonLink, Field, Input, Modal, Segmented, Select } from '../../components/ui';
import { brl, money, toNumber } from '../../utils/format';
import { today } from '../../utils/dates';
import { useCaixa } from './useCaixa';

const PayModal = ({ bill, onClose, onPaid }) => {
  const { banks } = useCaixa();
  const active = banks.filter((b) => b.is_active);
  const income = bill.type === 'REVENUE';
  const [form, setForm] = useState({ date: today(), amount: money(bill.amount), bank: String(bill.bank_account_id ?? (active.length === 1 ? active[0].id : '')), rest: 'open' });
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);
  const set = (patch) => { setForm((f) => ({ ...f, ...patch })); setError(null); };
  const value = toNumber(form.amount);
  const diff = Math.round((value - bill.amount) * 100) / 100;

  if (active.length === 0) {
    return (
      <Modal open onClose={onClose} size="sm" title="Cadastre um banco primeiro" footer={<><Button onClick={onClose}>Agora não</Button><ButtonLink to="/caixa/bancos" variant="primary">Cadastrar banco</ButtonLink></>}>
        <p className="text-ink-2">Com o banco e o saldo de hoje, cada conta paga ou recebida atualiza o caixa sozinha.</p>
      </Modal>
    );
  }
  const save = async (e) => {
    e.preventDefault();
    if (!(value > 0)) { setError('Informe o valor, por exemplo 1.250,00.'); return; }
    if (!form.bank) { setError('Escolha o banco.'); return; }
    setBusy(true);
    try {
      const { data } = await http.post(`/bills/${bill.id}/pay`, { date: form.date, amount: value, bank_account_id: form.bank, rest: diff < 0 ? form.rest : 'closed' });
      onPaid(bill, data, { amount: value, date: form.date });
    } catch (err) { setError(errorMessage(err)); setBusy(false); }
  };
  return (
    <Modal
      open onClose={onClose} size="sm" title={bill.description} description={`${income ? 'A receber' : 'A pagar'}: ${brl(bill.amount)}`}
      footer={<><Button onClick={onClose}>Cancelar</Button><Button variant="primary" type="submit" form="pagar" loading={busy}>{income ? 'Recebi' : 'Paguei'}</Button></>}
    >
      <form id="pagar" noValidate onSubmit={save} className="space-y-4">
        <div className="grid grid-cols-2 gap-4">
          <Field label={income ? 'Dia que recebeu' : 'Dia que pagou'}><Input type="date" max={today()} value={form.date} onChange={(e) => set({ date: e.target.value })} /></Field>
          <Field label="Valor"><Input prefix="R$" inputMode="decimal" value={form.amount} onChange={(e) => set({ amount: e.target.value })} /></Field>
        </div>
        <Field label="Banco"><Select value={form.bank} onChange={(e) => set({ bank: e.target.value })}><option value="">Escolher</option>{active.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}</Select></Field>
        {value > 0 && diff < 0 && (
          <div>
            <p className="font-semibold text-sm mb-1.5">Faltam {brl(-diff)}</p>
            <Segmented label="O que fazer com o que falta" value={form.rest} onChange={(rest) => set({ rest })} items={[{ id: 'open', label: 'Continua em aberto' }, { id: 'closed', label: 'Foi desconto' }]} />
          </div>
        )}
        {diff > 0 && <p className="text-sm text-ink-2">{brl(diff)} a mais entram no resultado como juros {income ? 'recebidos' : 'e multas'}.</p>}
        {error && <Alert tone="error">{error}</Alert>}
      </form>
    </Modal>
  );
};

export default PayModal;
