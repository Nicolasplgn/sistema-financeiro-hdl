// Categorias das contas do Caixa e do detalhamento dos meses. Valem para todas as
// empresas, e cada uma diz em que linha do resultado o valor aparece.
import React, { useState } from 'react';
import { Plus, Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import http, { errorMessage } from '../../services/http';
import { useSession } from '../../app/SessionContext';
import { useLoad } from '../../hooks/useLoad';
import { Button, Field, IconButton, Input, Loading, LoadError, Modal, Section, Segmented, Select } from '../../components/ui';
import { SelectCell, SheetFrame, TextCell } from '../../components/ui/sheet';
import { useConfirm } from '../../components/ui/useConfirm';

const fromBalancete = (name) => /\(Balancete\)$/.test(name);

const LineOptions = ({ lines, type }) => {
  const groups = [...new Set(lines.filter((l) => l.type === type).map((l) => l.group))];
  return groups.map((g) => <optgroup key={g} label={g}>{lines.filter((l) => l.type === type && l.group === g).map((l) => <option key={l.id} value={l.id}>{l.label}</option>)}</optgroup>);
};

const NewCategoryModal = ({ lines, onClose, onSaved }) => {
  const [form, setForm] = useState({ name: '', type: 'EXPENSE', dre_line: '' });
  const [busy, setBusy] = useState(false);
  const save = async (e) => {
    e.preventDefault();
    setBusy(true);
    try { await http.post('/categories', form); onSaved(form.name); } catch (err) { toast.error(errorMessage(err)); setBusy(false); }
  };
  return (
    <Modal open onClose={onClose} size="sm" title="Nova categoria" footer={<><Button onClick={onClose}>Cancelar</Button><Button variant="primary" type="submit" form="categoria" loading={busy}>Criar categoria</Button></>}>
      <form id="categoria" onSubmit={save} className="space-y-4">
        <Segmented label="Tipo" value={form.type} onChange={(type) => setForm({ ...form, type, dre_line: '' })} items={[{ id: 'EXPENSE', label: 'Saída' }, { id: 'REVENUE', label: 'Entrada' }]} />
        <Field label="Nome"><Input required maxLength={100} value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} /></Field>
        <Field label="Onde aparece no resultado"><Select required value={form.dre_line} onChange={(e) => setForm({ ...form, dre_line: e.target.value })}><option value="">Escolher</option><LineOptions lines={lines} type={form.type} /></Select></Field>
      </form>
    </Modal>
  );
};

const CategoryTable = ({ title, rows, lines, editable, onSave, onRemove }) => (
  <Section title={title}>
    <SheetFrame>
      <table className="sheet min-w-[640px]">
        <thead><tr><th className="text-left">Categoria</th><th className="text-left w-[42%]">Onde aparece no resultado</th><th className="text-right w-[130px]">Lançamentos</th><th className="w-[52px]" aria-label="Ações" /></tr></thead>
        <tbody>
          {rows.map((c) => (
            <tr key={c.id}>
              {editable && !fromBalancete(c.name) ? <TextCell required value={c.name} label={`Nome de ${c.name}`} onCommit={(name) => onSave(c, { name })} /> : <td className="cell">{c.name}</td>}
              {fromBalancete(c.name) ? <td className="cell text-ink-2">Usada na importação de balancete</td>
                : editable ? <SelectCell value={c.dre_line ?? ''} label={`Onde ${c.name} aparece no resultado`} onChange={(dre_line) => dre_line && onSave(c, { dre_line })}>{!c.dre_line && <option value="">Escolher</option>}<LineOptions lines={lines} type={c.type} /></SelectCell>
                  : <td className="cell">{lines.find((l) => l.type === c.type && l.id === c.dre_line)?.label ?? '–'}</td>}
              <td className="cell text-right num">{c.used_in}</td>
              <td className="cell !px-1 text-center">{editable && Number(c.used_in) === 0 && !fromBalancete(c.name) && <IconButton size="sm" icon={Trash2} label={`Excluir ${c.name}`} onClick={() => onRemove(c)} />}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </SheetFrame>
  </Section>
);

const CategoriasPage = () => {
  const { isAdmin } = useSession();
  const { data, error, reload } = useLoad('/categories');
  const lines = useLoad('/dre-lines');
  const [confirm, confirmDialog] = useConfirm();
  const [creating, setCreating] = useState(false);
  if ((error && !data) || lines.error) return <LoadError onRetry={() => { reload(); lines.reload(); }}>{error || lines.error}</LoadError>;
  if (!data || !lines.data) return <Loading />;
  const save = async (c, patch) => {
    try { await http.put(`/categories/${c.id}`, patch); toast.success(`${patch.name ?? c.name} salva.`); } catch (e) { toast.error(errorMessage(e)); }
    reload();
  };
  const remove = async (c) => {
    if (!await confirm({ title: `Excluir ${c.name}?`, description: 'Nenhum lançamento usa esta categoria.', confirmLabel: 'Excluir', danger: true })) return;
    try { await http.delete(`/categories/${c.id}`); toast.success('Categoria excluída.'); reload(); } catch (e) { toast.error(errorMessage(e)); }
  };
  const order = (rows) => [...rows].sort((a, b) => fromBalancete(a.name) - fromBalancete(b.name));
  const table = { lines: lines.data, editable: isAdmin, onSave: save, onRemove: remove };
  return (
    <div className="space-y-8">
      {confirmDialog}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <p className="text-ink-2 max-w-[70ch]">Dizem em que linha do resultado cada conta entra e valem para todas as empresas. Mudar o lugar de uma categoria muda também os meses em que ela já foi usada.</p>
        {isAdmin && <Button variant="primary" icon={Plus} onClick={() => setCreating(true)}>Nova categoria</Button>}
      </div>
      <CategoryTable title="Saídas" rows={order(data.filter((c) => c.type !== 'REVENUE'))} {...table} />
      <CategoryTable title="Entradas" rows={order(data.filter((c) => c.type === 'REVENUE'))} {...table} />
      {creating && <NewCategoryModal lines={lines.data} onClose={() => setCreating(false)} onSaved={(name) => { setCreating(false); reload(); toast.success(`${name} criada.`); }} />}
    </div>
  );
};

export default CategoriasPage;
