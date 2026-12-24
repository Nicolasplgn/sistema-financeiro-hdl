// Empresas e grupos. Cada empresa tem os seus meses, a sua DRE e os seus preços.
import React, { useState } from 'react';
import { MoreVertical, Pencil, Plus, Trash2 } from 'lucide-react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { toast } from 'sonner';
import http, { errorMessage } from '../../services/http';
import { useSession } from '../../app/SessionContext';
import { Alert, Button, EmptyState, Field, IconButton, Input, Loading, LoadError, Modal, Panel, Section, Select, Textarea } from '../../components/ui';
import Menu, { MenuItem } from '../../components/ui/Menu';
import { useConfirm } from '../../components/ui/useConfirm';
import { formatDoc, plural, REGIME_LABEL } from '../../utils/format';
import CnpjField from './CnpjField';

const EMPTY = { name: '', trade_name: '', tax_id: '', tax_regime: 'SIMPLES', group_id: '' };

const CompanyModal = ({ company, groups, onClose, onSaved }) => {
  const [form, setForm] = useState({ ...EMPTY, ...company, trade_name: company?.trade_name ?? '', tax_id: formatDoc(company?.tax_id, ''), group_id: company?.group_id ?? '' });
  const [busy, setBusy] = useState(false);
  const set = (patch) => setForm((f) => ({ ...f, ...patch }));
  const save = async (e) => {
    e.preventDefault();
    setBusy(true);
    const { name, trade_name, tax_id, tax_regime, group_id } = form;
    const body = { name, trade_name, tax_id, tax_regime, group_id: group_id || null };
    try {
      const r = company?.id ? await http.put(`/companies/${company.id}`, body) : await http.post('/companies', body);
      onSaved(company?.id ?? r.data.id, trade_name || name, !company?.id);
    } catch (err) { toast.error(errorMessage(err)); setBusy(false); }
  };
  return (
    <Modal open onClose={onClose} title={company?.id ? 'Editar empresa' : 'Nova empresa'} footer={<><Button onClick={onClose}>Cancelar</Button><Button variant="primary" type="submit" form="empresa" loading={busy}>Salvar empresa</Button></>}>
      <form id="empresa" onSubmit={save} className="space-y-4">
        <CnpjField required value={form.tax_id} onChange={(tax_id) => set({ tax_id })} placeholder="00.000.000/0000-00" hint="A busca preenche o nome e o regime pela Receita." onFound={(d) => set({ tax_id: formatDoc(d.taxId), name: d.name, trade_name: d.tradeName, tax_regime: d.taxRegime })} />
        <Field label="Razão social"><Input required maxLength={150} value={form.name} onChange={(e) => set({ name: e.target.value })} /></Field>
        <Field label="Nome curto" hint="É o que aparece no menu."><Input maxLength={150} value={form.trade_name} onChange={(e) => set({ trade_name: e.target.value })} /></Field>
        <div className="grid sm:grid-cols-2 gap-4">
          <Field label="Regime tributário" hint="A busca não distingue Lucro Real de Presumido: confira."><Select value={form.tax_regime} onChange={(e) => set({ tax_regime: e.target.value })}>{Object.entries(REGIME_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</Select></Field>
          <Field label="Grupo"><Select value={form.group_id} onChange={(e) => set({ group_id: e.target.value })}><option value="">Nenhum</option>{groups.map((g) => <option key={g.id} value={g.id}>{g.name}</option>)}</Select></Field>
        </div>
        {company?.id && form.tax_regime !== company.tax_regime && <Alert tone="warning">Mudar o regime muda o custo de compra das fichas técnicas e, com ele, os preços.</Alert>}
      </form>
    </Modal>
  );
};

const DeleteCompanyModal = ({ company, onClose, onDeleted }) => {
  const [typed, setTyped] = useState('');
  const [busy, setBusy] = useState(false);
  const match = typed.trim() === company.name;
  const remove = async (e) => {
    e.preventDefault();
    if (!match) return;
    setBusy(true);
    try { await http.delete(`/companies/${company.id}`, { data: { confirm: typed.trim() } }); onDeleted(); } catch (err) { toast.error(errorMessage(err)); setBusy(false); }
  };
  return (
    <Modal open onClose={onClose} size="sm" title={`Excluir ${company.trade_name || company.name}?`} footer={<><Button onClick={onClose}>Cancelar</Button><Button variant="danger" type="submit" form="excluir-empresa" disabled={!match} loading={busy}>Excluir empresa</Button></>}>
      <form id="excluir-empresa" onSubmit={remove} className="space-y-4">
        <p className="text-ink-2">Apaga os meses, a DRE, os preços, as fichas, os clientes e a meta desta empresa. Não dá para desfazer.</p>
        <Field label="Para confirmar, digite a razão social" hint={company.name}><Input autoComplete="off" value={typed} onChange={(e) => setTyped(e.target.value)} /></Field>
      </form>
    </Modal>
  );
};

const GroupModal = ({ onClose, onSaved }) => {
  const [form, setForm] = useState({ name: '', description: '' });
  const [busy, setBusy] = useState(false);
  const save = async (e) => {
    e.preventDefault();
    setBusy(true);
    try { await http.post('/groups', form); onSaved(); } catch (err) { toast.error(errorMessage(err)); setBusy(false); }
  };
  return (
    <Modal open onClose={onClose} size="sm" title="Novo grupo" footer={<><Button onClick={onClose}>Cancelar</Button><Button variant="primary" type="submit" form="grupo" loading={busy}>Criar grupo</Button></>}>
      <form id="grupo" onSubmit={save} className="space-y-4">
        <Field label="Nome do grupo"><Input required maxLength={120} value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} /></Field>
        <Field label="Descrição (opcional)"><Textarea value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} /></Field>
        <p className="text-sm text-ink-2">Depois, edite cada empresa e escolha este grupo.</p>
      </form>
    </Modal>
  );
};

const EmpresasPage = () => {
  const { user, isAdmin, companies, groups, companyId, loadingScopes, scopesError, reloadScopes, setScope } = useSession();
  const [params, setParams] = useSearchParams();
  const navigate = useNavigate();
  const [confirm, confirmDialog] = useConfirm();
  const [editing, setEditing] = useState(null);
  const [deleting, setDeleting] = useState(null);
  const [newGroup, setNewGroup] = useState(false);
  const [q, setQ] = useState('');

  if (loadingScopes) return <Loading />;
  if (scopesError) return <LoadError onRetry={reloadScopes}>{scopesError}</LoadError>;

  const groupName = (id) => groups.find((g) => g.id === id)?.name;
  const term = q.trim().toLowerCase();
  const list = companies.filter((c) => !term || [c.name, c.trade_name, c.tax_id, groupName(c.group_id)].some((v) => String(v ?? '').toLowerCase().includes(term)));
  const creating = params.get('nova') === '1';
  const closeForm = () => { setEditing(null); if (creating) setParams({}, { replace: true }); };
  const open = (scope) => { setScope(scope); navigate('/inicio'); };
  const removeGroup = async (g) => {
    if (!await confirm({ title: `Excluir o grupo ${g.name}?`, description: 'As empresas continuam cadastradas, só ficam sem grupo.', confirmLabel: 'Excluir grupo', danger: true })) return;
    try { await http.delete(`/groups/${g.id}`); toast.success('Grupo excluído.'); reloadScopes(); } catch (e) { toast.error(errorMessage(e)); }
  };

  return (
    <div className="space-y-10">
      {confirmDialog}
      <Section title="Empresas" description="Cada uma tem os seus meses, o seu resultado e os seus preços." actions={<Button variant="primary" icon={Plus} onClick={() => setParams({ nova: '1' })}>Nova empresa</Button>}>
        {companies.length > 8 && <Input type="search" aria-label="Procurar empresa" placeholder="Procurar por nome, CNPJ ou grupo" value={q} onChange={(e) => setQ(e.target.value)} className="!max-w-[380px] mb-3" />}
        {list.length === 0 ? <EmptyState title={companies.length ? 'Nenhuma empresa com esse nome' : 'Nenhuma empresa cadastrada'} description={companies.length ? undefined : 'Com o CNPJ, os dados são preenchidos sozinhos.'} /> : (
          <Panel padded={false} className="overflow-x-auto">
            <table className="list min-w-[720px]">
              <thead><tr><th>Empresa</th><th>CNPJ</th><th>Regime</th><th>Grupo</th><th aria-label="Ações" /></tr></thead>
              <tbody>
                {list.map((c) => (
                  <tr key={c.id}>
                    <td><strong className="font-semibold">{c.trade_name || c.name}</strong>{c.trade_name && c.trade_name !== c.name && <span className="block text-sm text-ink-2">{c.name}</span>}</td>
                    <td className="num whitespace-nowrap">{formatDoc(c.tax_id)}</td>
                    <td className="whitespace-nowrap">{REGIME_LABEL[c.tax_regime] ?? 'Não informado'}</td>
                    <td>{groupName(c.group_id) ?? '–'}</td>
                    <td>
                      <div className="flex justify-end gap-1.5">
                        <Button size="sm" disabled={c.id === companyId} onClick={() => open({ type: 'company', id: c.id })}>{c.id === companyId ? 'Aberta' : 'Abrir'}</Button>
                        <IconButton size="sm" icon={Pencil} label={`Editar ${c.trade_name || c.name}`} onClick={() => setEditing(c)} />
                        {(isAdmin || String(c.owner_id) === String(user.id)) && <IconButton size="sm" icon={Trash2} label={`Excluir ${c.trade_name || c.name}`} onClick={() => setDeleting(c)} />}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </Panel>
        )}
      </Section>
      <Section title="Grupos" description="Um grupo soma as empresas dele no Início, na Análise e nas Projeções." actions={<Button icon={Plus} onClick={() => setNewGroup(true)}>Novo grupo</Button>}>
        {groups.length === 0 ? <p className="text-ink-2">Nenhum grupo criado.</p> : (
          <Panel padded={false}>
            <ul className="divide-y divide-line">
              {groups.map((g) => {
                const total = companies.filter((c) => c.group_id === g.id).length;
                return (
                  <li key={g.id} className="flex items-center gap-3 px-4 py-3">
                    <div className="min-w-0 flex-1"><p className="font-semibold">{g.name}</p><p className="text-sm text-ink-2">{plural(total, 'empresa', 'empresas')}{g.description ? `. ${g.description}` : ''}</p></div>
                    <Button size="sm" disabled={total === 0} onClick={() => open({ type: 'group', id: g.id })}>Ver somado</Button>
                    <Menu align="right" trigger={({ toggle, props }) => <IconButton size="sm" icon={MoreVertical} label={`Mais opções de ${g.name}`} onClick={toggle} {...props} />}>{(close) => <MenuItem icon={Trash2} onClick={() => { close(); removeGroup(g); }}>Excluir grupo</MenuItem>}</Menu>
                  </li>
                );
              })}
            </ul>
          </Panel>
        )}
      </Section>
      {(editing || creating) && <CompanyModal company={editing} groups={groups} onClose={closeForm} onSaved={(id, name, isNew) => { closeForm(); reloadScopes(); if (isNew) setScope({ type: 'company', id }); toast.success(isNew ? `${name} cadastrada e aberta.` : `${name} salva.`); }} />}
      {deleting && <DeleteCompanyModal company={deleting} onClose={() => setDeleting(null)} onDeleted={() => { setDeleting(null); reloadScopes(); toast.success('Empresa excluída.'); }} />}
      {newGroup && <GroupModal onClose={() => setNewGroup(false)} onSaved={() => { setNewGroup(false); reloadScopes(); toast.success('Grupo criado.'); }} />}
    </div>
  );
};

export default EmpresasPage;
