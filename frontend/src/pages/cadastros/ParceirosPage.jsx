// Clientes e fornecedores da empresa: aparecem no detalhamento dos meses e no ranking.
import React, { useState } from 'react';
import { Pencil, Plus, Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import http, { errorMessage } from '../../services/http';
import { useSession } from '../../app/SessionContext';
import ScopeGate from '../../app/ScopeGate';
import { useLoad } from '../../hooks/useLoad';
import { Button, EmptyState, Field, IconButton, Input, Loading, LoadError, Modal, Panel, Segmented } from '../../components/ui';
import { useConfirm } from '../../components/ui/useConfirm';
import { formatDoc } from '../../utils/format';
import CnpjField from './CnpjField';

const TYPE_LABEL = { CLIENT: 'Cliente', SUPPLIER: 'Fornecedor', BOTH: 'Cliente e fornecedor' };

const PartnerModal = ({ partner, companyId, onClose, onSaved }) => {
  const [form, setForm] = useState({ name: partner?.name ?? '', tax_id: formatDoc(partner?.tax_id, ''), type: partner?.type ?? 'CLIENT', phone: partner?.phone ?? '', email: partner?.email ?? '' });
  const [busy, setBusy] = useState(false);
  const set = (patch) => setForm((f) => ({ ...f, ...patch }));
  const save = async (e) => {
    e.preventDefault();
    setBusy(true);
    const body = { ...form, tax_id: form.tax_id.replace(/\D/g, '') };
    try {
      if (partner?.id) await http.put(`/partners/${partner.id}`, body); else await http.post('/partners', { ...body, company_id: companyId });
      onSaved(form.name);
    } catch (err) { toast.error(errorMessage(err)); setBusy(false); }
  };
  return (
    <Modal open onClose={onClose} title={partner?.id ? 'Editar cadastro' : 'Novo cliente ou fornecedor'} footer={<><Button onClick={onClose}>Cancelar</Button><Button variant="primary" type="submit" form="parceiro" loading={busy}>Salvar</Button></>}>
      <form id="parceiro" onSubmit={save} className="space-y-4">
        <Segmented label="Tipo" value={form.type} onChange={(type) => set({ type })} items={[{ id: 'CLIENT', label: 'Cliente' }, { id: 'SUPPLIER', label: 'Fornecedor' }, { id: 'BOTH', label: 'Os dois' }]} />
        <CnpjField label="CNPJ ou CPF (opcional)" value={form.tax_id} onChange={(tax_id) => set({ tax_id })} hint="Com o CNPJ, a busca preenche o nome." onFound={(d) => set({ tax_id: formatDoc(d.taxId), name: d.tradeName || d.name, phone: form.phone || d.phone })} />
        <Field label="Nome"><Input required maxLength={150} value={form.name} onChange={(e) => set({ name: e.target.value })} /></Field>
        <div className="grid sm:grid-cols-2 gap-4">
          <Field label="Telefone"><Input type="tel" maxLength={20} value={form.phone} onChange={(e) => set({ phone: e.target.value })} /></Field>
          <Field label="E-mail"><Input type="email" maxLength={100} value={form.email} onChange={(e) => set({ email: e.target.value })} /></Field>
        </div>
      </form>
    </Modal>
  );
};

const Partners = () => {
  const { companyId, company } = useSession();
  const { data, error, reload } = useLoad('/partners', { companyId });
  const [confirm, confirmDialog] = useConfirm();
  const [editing, setEditing] = useState(null);
  const [filter, setFilter] = useState('ALL');
  const [q, setQ] = useState('');
  if (error && !data) return <LoadError onRetry={reload}>{error}</LoadError>;
  if (!data) return <Loading />;
  const term = q.trim().toLowerCase();
  const digits = term.replace(/\D/g, '');
  const list = data.filter((p) => (filter === 'ALL' || p.type === filter || p.type === 'BOTH') && (!term || p.name.toLowerCase().includes(term) || (digits && String(p.tax_id ?? '').replace(/\D/g, '').includes(digits))));
  const remove = async (p) => {
    if (!await confirm({ title: `Excluir ${p.name}?`, description: 'O cadastro não aparece em nenhum lançamento e pode ser excluído.', confirmLabel: 'Excluir', danger: true })) return;
    try { await http.delete(`/partners/${p.id}`); toast.success(`${p.name} excluído.`); reload(); } catch (e) { toast.error(errorMessage(e)); }
  };
  return (
    <div className="space-y-4">
      {confirmDialog}
      <div className="flex flex-wrap items-center gap-3">
        <Input type="search" aria-label="Procurar" placeholder="Procurar por nome ou documento" value={q} onChange={(e) => setQ(e.target.value)} className="!w-[300px] max-w-full" />
        <Segmented label="Tipo" value={filter} onChange={setFilter} items={[{ id: 'ALL', label: 'Todos' }, { id: 'CLIENT', label: 'Clientes' }, { id: 'SUPPLIER', label: 'Fornecedores' }]} />
        <Button edits variant="primary" icon={Plus} className="sm:ml-auto" onClick={() => setEditing({})}>Novo cadastro</Button>
      </div>
      {list.length === 0 ? <EmptyState title={data.length ? 'Nada encontrado' : `${company.trade_name || company.name} ainda não tem clientes nem fornecedores`} description={data.length ? 'Tente outro nome ou outro filtro.' : 'Escolha um deles em cada linha do detalhamento do mês e a Análise mostra quem mais compra e quem mais recebe.'} /> : (
        <Panel padded={false} className="overflow-x-auto">
          <table className="list min-w-[760px]">
            <thead><tr><th>Nome</th><th>Tipo</th><th>CNPJ ou CPF</th><th>Contato</th><th className="r">Lançamentos</th><th aria-label="Ações" /></tr></thead>
            <tbody>
              {list.map((p) => (
                <tr key={p.id}>
                  <td className="font-semibold">{p.name}</td><td className="whitespace-nowrap">{TYPE_LABEL[p.type] ?? p.type}</td><td className="num whitespace-nowrap">{formatDoc(p.tax_id)}</td>
                  <td>{p.email || p.phone ? <>{p.email && <span className="block">{p.email}</span>}{p.phone && <span className="block num">{p.phone}</span>}</> : '–'}</td>
                  <td className="r num">{p.used_in}</td>
                  <td><div className="flex justify-end gap-1"><IconButton edits size="sm" icon={Pencil} label={`Editar ${p.name}`} onClick={() => setEditing(p)} /><IconButton edits size="sm" icon={Trash2} disabled={Number(p.used_in) > 0} label={Number(p.used_in) > 0 ? `${p.name} está em lançamentos e não pode ser excluído` : `Excluir ${p.name}`} onClick={() => remove(p)} /></div></td>
                </tr>
              ))}
            </tbody>
          </table>
        </Panel>
      )}
      {editing && <PartnerModal partner={editing.id ? editing : null} companyId={companyId} onClose={() => setEditing(null)} onSaved={(name) => { setEditing(null); reload(); toast.success(`${name} salvo.`); }} />}
    </div>
  );
};

const ParceirosPage = () => <ScopeGate><Partners /></ScopeGate>;

export default ParceirosPage;
