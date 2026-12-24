import React, { useState } from 'react';
import { toast } from 'sonner';
import http, { errorMessage } from '../../services/http';
import { Alert, Button, Field, Input, Modal, Select } from '../../components/ui';
import { brl, toNumber } from '../../utils/format';
import { today } from '../../utils/dates';
import { useCaixa } from './useCaixa';

const TransferModal = ({ onClose, onDone }) => {
  const { companyId, banks } = useCaixa();
  const active = banks.filter((b) => b.is_active);
  const [form, setForm] = useState({ from: String(active[0]?.id ?? ''), to: String(active[1]?.id ?? ''), amount: '', date: today() });
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);
  const set = (patch) => { setForm((f) => ({ ...f, ...patch })); setError(null); };
  const save = async (e) => {
    e.preventDefault();
    setBusy(true);
    try {
      await http.post('/transfers', { companyId, from_account_id: form.from, to_account_id: form.to, amount: toNumber(form.amount), date: form.date });
      toast.success(`${brl(toNumber(form.amount))} transferidos.`);
      onDone();
    } catch (err) { setError(errorMessage(err)); setBusy(false); }
  };
  const options = active.map((b) => <option key={b.id} value={b.id}>{b.name}: {brl(b.saldo)}</option>);
  return (
    <Modal open onClose={onClose} size="sm" title="Transferir entre bancos" description="Muda onde o dinheiro está. Não entra no resultado." footer={<><Button onClick={onClose}>Cancelar</Button><Button variant="primary" type="submit" form="transferir" loading={busy}>Registrar</Button></>}>
      <form id="transferir" noValidate onSubmit={save} className="space-y-4">
        <Field label="Saiu de"><Select value={form.from} onChange={(e) => set({ from: e.target.value })}>{options}</Select></Field>
        <Field label="Foi para"><Select value={form.to} onChange={(e) => set({ to: e.target.value })}>{options}</Select></Field>
        <div className="grid grid-cols-2 gap-4">
          <Field label="Valor"><Input prefix="R$" inputMode="decimal" placeholder="0,00" value={form.amount} onChange={(e) => set({ amount: e.target.value })} /></Field>
          <Field label="Dia"><Input type="date" max={today()} value={form.date} onChange={(e) => set({ date: e.target.value })} /></Field>
        </div>
        {error && <Alert tone="error">{error}</Alert>}
      </form>
    </Modal>
  );
};

export default TransferModal;
