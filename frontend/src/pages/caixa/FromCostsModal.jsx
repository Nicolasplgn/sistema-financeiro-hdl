// Começo rápido: custos fixos, folha e pró-labore já cadastrados em Preços viram
// contas mensais. A pessoa confere valor, dia e categoria antes de criar.
import React, { useState } from 'react';
import { toast } from 'sonner';
import http, { errorMessage } from '../../services/http';
import { useLoad } from '../../hooks/useLoad';
import { Alert, Button, ButtonLink, EmptyState, Loading, Modal } from '../../components/ui';
import { NumberCell, SelectCell, SheetFrame } from '../../components/ui/sheet';
import { brl, plural } from '../../utils/format';
import { useCaixa } from './useCaixa';
import { CategoryOptions } from './BillFields';

const Form = ({ items, companyId, onClose, onDone }) => {
  const { banks } = useCaixa();
  const active = banks.filter((b) => b.is_active);
  const [rows, setRows] = useState(() => items.map((i) => ({ ...i, use: !i.ja_tem, bank: active.length === 1 ? String(active[0].id) : '' })));
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);
  const edit = (origin, patch) => { setRows((list) => list.map((r) => (r.origin === origin ? { ...r, ...patch } : r))); setError(null); };
  const chosen = rows.filter((r) => r.use && !r.ja_tem);
  const save = async () => {
    setBusy(true);
    try {
      await http.post('/bills/from-costs', { companyId, items: chosen.map((r) => ({ origin: r.origin, amount: r.valor, day: r.day, previous_month: r.previous_month, category_id: r.category_id, bank_account_id: r.bank || null })) });
      toast.success(`${plural(chosen.length, 'custo virou conta mensal', 'custos viraram contas mensais')}.`);
      onDone();
    } catch (e) { setError(errorMessage(e)); setBusy(false); }
  };
  return (
    <>
      <SheetFrame maxHeight="54vh">
        <table className="sheet min-w-[860px]">
          <thead className="sticky top-0 z-[3]"><tr><th className="w-11"><span className="sr-only">Trazer</span></th><th className="text-left">Conta</th><th className="text-right w-[130px]">Por mês</th><th className="text-right w-[84px]">Vence dia</th><th className="text-left w-[150px]">Paga</th><th className="text-left w-[200px]">Categoria</th><th className="text-left w-[120px]">Banco</th></tr></thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.origin} className={r.use ? '' : 'opacity-60'}>
                <td className="cell !px-0 text-center"><input type="checkbox" className="w-4 h-4 accent-[var(--brand)]" checked={r.use} disabled={r.ja_tem} aria-label={`Trazer ${r.nome}`} onChange={(e) => edit(r.origin, { use: e.target.checked })} /></td>
                <td className="cell"><span className="block py-1.5">{r.nome}{r.pessoas > 0 && <span className="block text-xs text-ink-2">{plural(r.pessoas, 'pessoa', 'pessoas')}, uma linha só</span>}{r.ja_tem && <span className="block text-xs text-ink-2">Já é uma conta mensal</span>}</span></td>
                <NumberCell value={r.valor} min={0.01} label={`Valor de ${r.nome}`} disabled={r.ja_tem} onCommit={(valor) => edit(r.origin, { valor })} />
                <NumberCell value={r.day} min={1} format="int" label={`Dia do vencimento de ${r.nome}`} disabled={r.ja_tem} onCommit={(day) => edit(r.origin, { day: Math.min(31, Math.round(day)) })} />
                <SelectCell value={r.previous_month ? 'anterior' : 'mesmo'} label={`Mês a que ${r.nome} pertence`} disabled={r.ja_tem} onChange={(v) => edit(r.origin, { previous_month: v === 'anterior' })}><option value="mesmo">o próprio mês</option><option value="anterior">o mês anterior</option></SelectCell>
                <SelectCell value={r.category_id ?? ''} label={`Categoria de ${r.nome}`} disabled={r.ja_tem} onChange={(v) => edit(r.origin, { category_id: v })}><CategoryOptions type="EXPENSE" /></SelectCell>
                <SelectCell value={r.bank} label={`Banco de ${r.nome}`} disabled={r.ja_tem} onChange={(v) => edit(r.origin, { bank: v })}><option value="">Ao pagar</option>{active.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}</SelectCell>
              </tr>
            ))}
          </tbody>
        </table>
      </SheetFrame>
      <p className="mt-3 text-sm text-ink-2">Valem da próxima cobrança em diante, sem mexer nos meses que já passaram nem nos custos de Preços.</p>
      {error && <Alert tone="error" className="mt-3">{error}</Alert>}
      <div className="mt-5 flex flex-wrap items-center justify-end gap-x-4 gap-y-3">
        <p className="mr-auto num"><strong>{brl(chosen.reduce((a, r) => a + r.valor, 0))}</strong> por mês em {plural(chosen.length, 'conta', 'contas')}</p>
        <Button onClick={onClose}>Cancelar</Button>
        <Button variant="primary" loading={busy} disabled={chosen.length === 0} onClick={save}>Criar contas mensais</Button>
      </div>
    </>
  );
};

const FromCostsModal = ({ onClose, onDone }) => {
  const { companyId } = useCaixa();
  const { data, error, reload } = useLoad('/bills/from-costs', { companyId });
  return (
    <Modal open onClose={onClose} size="xl" title="Trazer os custos de Preços" description="Confira o dia do vencimento e tire o que não quiser. A folha paga em janeiro pertence a dezembro: por isso vem como “o mês anterior”.">
      {error ? <Alert tone="error" action={<Button size="sm" onClick={reload}>Tentar de novo</Button>}>{error}</Alert>
        : !data ? <Loading className="!py-12" />
          : data.length === 0 ? <EmptyState className="!py-4" title="Ainda não há custos em Preços" description="Cadastre custos fixos, folha e pró-labore lá, ou digite as contas direto no Caixa." action={<ButtonLink to="/precos/custos">Abrir os custos</ButtonLink>} />
            : <Form items={data} companyId={companyId} onClose={onClose} onDone={onDone} />}
    </Modal>
  );
};

export default FromCostsModal;
