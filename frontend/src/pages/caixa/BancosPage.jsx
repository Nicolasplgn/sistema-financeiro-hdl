// Bancos: onde está o dinheiro. O saldo de hoje é o inicial mais o que se moveu depois.
import React, { useState } from 'react';
import { Archive, ArchiveRestore, ArrowLeftRight, Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import http, { errorMessage } from '../../services/http';
import { Alert, Button, CanEdit, Field, IconButton, Input, Modal, SheetLegend } from '../../components/ui';
import { useReadOnly } from '../../components/ui/readOnly';
import { CalcCell, NumberCell, SheetFrame, TextCell } from '../../components/ui/sheet';
import { useConfirm } from '../../components/ui/useConfirm';
import { brl, money, toInput, toNumber } from '../../utils/format';
import { today } from '../../utils/dates';
import { useCaixa } from './useCaixa';
import TransferModal from './TransferModal';

const AdjustModal = ({ bank, onClose, onDone }) => {
  const [value, setValue] = useState(toInput(bank.saldo));
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);
  const diff = Math.round((toNumber(value) - bank.saldo) * 100) / 100;
  const save = async (e) => {
    e.preventDefault();
    setBusy(true);
    try { await http.post(`/banks/${bank.id}/adjust`, { balance: toNumber(value) }); toast.success(`${bank.name} agora tem ${brl(toNumber(value))}.`); onDone(); } catch (err) { setError(errorMessage(err)); setBusy(false); }
  };
  return (
    <Modal open onClose={onClose} size="sm" title={`Acertar o saldo de ${bank.name}`} description={`Aqui está ${brl(bank.saldo)}. Quanto o banco mostra?`} footer={<><Button onClick={onClose}>Cancelar</Button><Button variant="primary" type="submit" form="acertar" disabled={diff === 0 || value.trim() === ''} loading={busy}>Acertar</Button></>}>
      <form id="acertar" onSubmit={save} className="space-y-4">
        <Field label="Saldo no banco" hint={diff !== 0 && value.trim() !== '' ? `Entra no extrato um acerto de ${diff > 0 ? '+' : '−'} ${brl(Math.abs(diff))}. Não mexe no resultado.` : 'Antes, veja se falta marcar alguma conta como paga ou recebida.'}>
          <Input prefix="R$" inputMode="decimal" value={value} onChange={(e) => { setValue(e.target.value); setError(null); }} />
        </Field>
        {error && <Alert tone="error">{error}</Alert>}
      </form>
    </Modal>
  );
};

/** Última linha: banco novo. */
const NewBankRow = ({ companyId, onDone }) => {
  const [form, setForm] = useState({ name: '', balance: '', date: today() });
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);
  const set = (patch) => { setForm((f) => ({ ...f, ...patch })); setError(null); };
  const save = async () => {
    if (!form.name.trim()) { setError('Informe o nome do banco.'); return; }
    if (form.balance.trim() === '') { setError('Informe o saldo. Se estiver zerado, digite 0.'); return; }
    setBusy(true);
    try {
      await http.post('/banks', { companyId, name: form.name, opening_balance: toNumber(form.balance), opening_date: form.date });
      toast.success(`${form.name.trim()} cadastrado, com ${brl(toNumber(form.balance))}.`);
      setForm({ name: '', balance: '', date: today() });
      onDone();
    } catch (e) { setError(errorMessage(e)); } finally { setBusy(false); }
  };
  const enter = (e) => { if (e.key === 'Enter') { e.preventDefault(); save(); } };
  return (
    <>
      <tr>
        <td className="input"><input className="sheet-input" maxLength={80} aria-label="Nome do banco novo" placeholder="Digite um banco novo" value={form.name} onChange={(e) => set({ name: e.target.value })} onKeyDown={enter} /></td>
        <td className="input"><input className="sheet-input right" inputMode="decimal" aria-label="Saldo inicial do banco novo" placeholder="0,00" value={form.balance} onChange={(e) => set({ balance: e.target.value })} onBlur={() => form.balance.trim() && set({ balance: money(toNumber(form.balance)) })} onKeyDown={enter} /></td>
        <td className="input"><input type="date" max={today()} className="sheet-input" aria-label="Dia do saldo do banco novo" value={form.date} onChange={(e) => set({ date: e.target.value })} onKeyDown={enter} /></td>
        <td className="calc" />
        <td className="input !px-2 text-right"><Button size="sm" variant="primary" loading={busy} onClick={save}>Incluir</Button></td>
      </tr>
      {error && <tr><td colSpan={5} className="input"><p role="alert" className="px-2.5 py-2 text-sm font-semibold text-neg">{error}</p></td></tr>}
    </>
  );
};

const BancosPage = () => {
  const readOnly = useReadOnly();
  const { companyId, banks, refresh } = useCaixa();
  const [open, setOpen] = useState(null);
  const [confirm, confirmDialog] = useConfirm();
  const active = banks.filter((b) => b.is_active);
  const run = async (work, message) => { try { await work(); toast.success(message); } catch (e) { toast.error(errorMessage(e)); } refresh(); };
  const save = (b, patch) => run(() => http.put(`/banks/${b.id}`, patch), `${patch.name ?? b.name} salvo.`);
  const remove = async (b) => { if (await confirm({ title: `Excluir ${b.name}?`, description: 'Nenhum pagamento passou por este banco. As contas que apontavam para ele ficam para escolher ao pagar.', confirmLabel: 'Excluir', danger: true })) run(() => http.delete(`/banks/${b.id}`), `${b.name} excluído.`); };

  return (
    <div className="space-y-5">
      {confirmDialog}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-ink-2 max-w-[80ch]">{readOnly ? (banks.length === 0 ? 'Nenhum banco cadastrado ainda.' : 'O saldo de cada banco, atualizado com o que foi pago e recebido.') : 'Informe quanto havia em cada banco em um dia. Daí em diante, o saldo anda sozinho com o que você paga e recebe. Se já pagou contas hoje e vai marcá-las aqui, use o saldo de antes delas.'}</p>
        {active.length > 1 && <Button edits icon={ArrowLeftRight} onClick={() => setOpen({ kind: 'transferir' })}>Transferir entre bancos</Button>}
      </div>
      <div className="space-y-3">
        <SheetLegend />
        <SheetFrame>
          <table className="sheet min-w-[820px]">
            <thead><tr><th className="text-left">Banco</th><th className="text-right w-[150px]">Saldo inicial</th><th className="text-left w-[160px]">No começo do dia</th><th className="text-right w-[160px]">Tem agora</th><th className="w-[190px]"><span className="sr-only">Ações</span></th></tr></thead>
            <tbody>
              {banks.map((b) => (
                <tr key={b.id} className={b.is_active ? '' : 'opacity-60'}>
                  <TextCell required value={b.name} label={`Nome de ${b.name}`} onCommit={(name) => save(b, { name })} />
                  <NumberCell value={b.opening_balance} label={`Saldo inicial de ${b.name}`} onCommit={(opening_balance) => save(b, { opening_balance })} />
                  <td className="input"><input type="date" max={today()} disabled={readOnly} className="sheet-input" aria-label={`Dia do saldo inicial de ${b.name}`} defaultValue={b.opening_date} key={b.opening_date} onBlur={(e) => { if (e.target.value && e.target.value !== b.opening_date) save(b, { opening_date: e.target.value }); }} /></td>
                  <CalcCell value={b.saldo} strong className={b.saldo < 0 ? '!text-neg' : ''} />
                  <td className="cell !px-2">
                    <span className="flex items-center justify-end gap-1">
                      {b.is_active ? <Button edits size="sm" onClick={() => setOpen({ kind: 'acertar', bank: b })}>Acertar saldo</Button> : <span className="text-sm text-ink-2">Arquivado</span>}
                      <IconButton edits size="sm" icon={b.is_active ? Archive : ArchiveRestore} label={b.is_active ? `Arquivar ${b.name}` : `Voltar a usar ${b.name}`} onClick={() => save(b, { is_active: !b.is_active })} />
                      {b.movimentos === 0 && <IconButton edits size="sm" variant="danger" icon={Trash2} label={`Excluir ${b.name}`} onClick={() => remove(b)} />}
                    </span>
                  </td>
                </tr>
              ))}
              <CanEdit><NewBankRow companyId={companyId} onDone={refresh} /></CanEdit>
              {banks.length > 1 && <tr className="total"><td className="cell">Total</td><td className="cell" /><td className="cell" /><td className="cell text-right num">{brl(banks.reduce((a, b) => a + Math.round(b.saldo * 100), 0) / 100)}</td><td className="cell" /></tr>}
            </tbody>
          </table>
        </SheetFrame>
      </div>
      {open?.kind === 'acertar' && <AdjustModal bank={open.bank} onClose={() => setOpen(null)} onDone={() => { setOpen(null); refresh(); }} />}
      {open?.kind === 'transferir' && <TransferModal onClose={() => setOpen(null)} onDone={() => { setOpen(null); refresh(); }} />}
    </div>
  );
};

export default BancosPage;
