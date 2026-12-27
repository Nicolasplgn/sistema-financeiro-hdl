// Usuários do sistema (só o administrador): acessos, licenças e entrada na conta de um cliente.
import React, { useState } from 'react';
import { Link2, LogIn, Pencil, Plus, Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import http, { errorMessage } from '../../services/http';
import { useSession } from '../../app/SessionContext';
import { useLoad } from '../../hooks/useLoad';
import AccessLink from '../../components/AccessLink';
import { Badge, Button, Field, Figures, IconButton, Input, Loading, LoadError, Modal, Panel, Select, Toggle } from '../../components/ui';
import { useConfirm } from '../../components/ui/useConfirm';
import { plural } from '../../utils/format';

const ROLE = { SUPER_ADMIN: 'Administrador', ADMIN: 'Cliente', MANAGER: 'Gestor', CLIENT: 'Consulta' };
/** Quem é da equipe de um escritório: os mesmos papéis, com outro nome. */
const OFFICE_ROLE = { ADMIN: 'Administrador do escritório', MANAGER: 'Equipe do escritório' };
const ROLE_HINT = {
  SUPER_ADMIN: 'Vê e altera tudo, inclusive usuários e empresas de todos.',
  ADMIN: 'Cadastra e cuida das próprias empresas, até o limite.',
  MANAGER: 'Trabalha nas próprias empresas e na empresa ligada ao acesso.',
  CLIENT: 'Só vê a empresa ligada ao acesso. Não altera nada.',
};
const day = (d) => (d ? new Date(d).toLocaleDateString('pt-BR') : 'nunca');

const UserModal = ({ user, companies, self, onClose, onSaved }) => {
  const [form, setForm] = useState({ full_name: user?.full_name ?? '', email: user?.email ?? '', role: user?.role ?? 'ADMIN', max_companies: user?.max_companies ?? 1, company_id: user?.company_id ?? '', is_active: user ? Number(user.is_active) !== 0 : true });
  const [busy, setBusy] = useState(false);
  const set = (patch) => setForm((f) => ({ ...f, ...patch }));
  const save = async (e) => {
    e.preventDefault();
    setBusy(true);
    const body = { ...form, max_companies: Number(form.max_companies), company_id: form.company_id || null };
    try {
      const { data } = user ? await http.put(`/admin/users/${user.id}`, body) : await http.post('/admin/users', body);
      onSaved(form.full_name, data.link);
    } catch (err) { toast.error(errorMessage(err)); setBusy(false); }
  };
  return (
    <Modal open onClose={onClose} title={user ? `Editar ${user.full_name}` : 'Novo usuário'} footer={<><Button onClick={onClose}>Cancelar</Button><Button variant="primary" type="submit" form="usuario" loading={busy}>{user ? 'Salvar usuário' : 'Criar convite'}</Button></>}>
      <form id="usuario" onSubmit={save} className="space-y-4" autoComplete="off">
        <Field label="Nome"><Input required maxLength={150} value={form.full_name} onChange={(e) => set({ full_name: e.target.value })} /></Field>
        <Field label="E-mail de acesso" hint={user ? 'O e-mail não muda depois de criado.' : 'Você recebe um link para mandar. A senha, a pessoa mesma cria.'}><Input required type="email" disabled={Boolean(user)} value={form.email} onChange={(e) => set({ email: e.target.value })} /></Field>
        <div className="grid sm:grid-cols-2 gap-4">
          <Field label="Tipo de acesso" hint={user?.office_id ? undefined : ROLE_HINT[form.role]}><Select value={form.role} onChange={(e) => set({ role: e.target.value })}>{Object.entries(user?.office_id ? OFFICE_ROLE : ROLE).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</Select></Field>
          {!user?.office_id && <Field label="Quantas empresas pode cadastrar" hint={user && form.role !== 'SUPER_ADMIN' ? `Usa ${user.companies_used} hoje.` : undefined}><Input type="number" min="0" max="9999" disabled={form.role === 'SUPER_ADMIN'} value={form.max_companies} onChange={(e) => set({ max_companies: e.target.value })} /></Field>}
        </div>
        {form.role !== 'SUPER_ADMIN' && !user?.office_id && <Field label="Empresa ligada ao acesso (opcional)" hint="Dá acesso a uma empresa cadastrada por outra pessoa."><Select value={form.company_id} onChange={(e) => set({ company_id: e.target.value })}><option value="">Nenhuma</option>{companies.map((c) => <option key={c.id} value={c.id}>{c.trade_name || c.name}</option>)}</Select></Field>}
        {user && !self && <Toggle checked={form.is_active} onChange={(is_active) => set({ is_active })} label="Acesso ativo" description="Desligado, a pessoa não entra, mas nada dela é apagado." />}
      </form>
    </Modal>
  );
};

const UsuariosPage = () => {
  const { user: me, companies, enterAs, reloadScopes } = useSession();
  const { data, error, reload } = useLoad('/admin/users');
  const [confirm, confirmDialog] = useConfirm();
  const [editing, setEditing] = useState(null);
  const [link, setLink] = useState(null);
  const [q, setQ] = useState('');
  if (error && !data) return <LoadError onRetry={reload}>{error}</LoadError>;
  if (!data) return <Loading />;
  // Quem só tem acesso a uma empresa de outro não cadastra nada: limite não diz respeito a essa pessoa.
  const linked = (u) => (Number(u.max_companies) === 0 || u.role === 'CLIENT') && Number(u.companies_used) === 0 && u.company_id;
  const limited = data.filter((u) => u.role !== 'SUPER_ADMIN' && !u.office_id && !linked(u));
  const full = (u) => limited.includes(u) && Number(u.companies_used) >= Number(u.max_companies);
  const companyOf = (u) => { const c = companies.find((x) => String(x.id) === String(u.company_id)); return c?.trade_name || c?.name || 'Uma empresa'; };
  const term = q.trim().toLowerCase();
  const list = data.filter((u) => !term || u.full_name.toLowerCase().includes(term) || u.email.toLowerCase().includes(term));
  const remove = async (u) => {
    const own = Number(u.companies_used);
    if (!await confirm({ title: `Excluir ${u.full_name}?`, description: `A pessoa perde o acesso.${own > 0 ? ` ${plural(own, 'empresa dela passa', 'empresas dela passam')} para você, com todos os dados.` : ''} Para só bloquear a entrada, desative o acesso na edição.`, confirmLabel: 'Excluir usuário', danger: true })) return;
    try { await http.delete(`/admin/users/${u.id}`); toast.success(`${u.full_name} excluído.`); reload(); reloadScopes(); } catch (e) { toast.error(errorMessage(e)); }
  };
  const newLink = async (u) => {
    if (!await confirm({ title: `Gerar uma senha nova para ${u.full_name}?`, description: 'A senha atual continua valendo até a pessoa abrir o link e criar outra.', confirmLabel: 'Gerar link' })) return;
    try { setLink({ name: u.full_name, link: (await http.post(`/admin/users/${u.id}/link`)).data }); } catch (e) { toast.error(errorMessage(e)); }
  };
  const enter = async (u) => {
    if (!await confirm({ title: `Entrar na conta de ${u.full_name}?`, description: 'Você vê e altera o sistema como essa pessoa. A entrada fica no histórico e uma faixa no topo traz de volta à sua conta.', confirmLabel: 'Entrar na conta' })) return;
    try { enterAs((await http.post('/admin/impersonate', { targetUserId: u.id })).data); } catch (e) { toast.error(errorMessage(e)); }
  };
  return (
    <div className="space-y-6">
      {confirmDialog}
      <Figures items={[{ label: 'Usuários', value: data.length }, { label: 'Cuidam das próprias empresas', value: limited.length }, { label: 'Empresas cadastradas', value: companies.length }, { label: 'No limite de empresas', value: limited.filter(full).length }]} />
      <div className="flex flex-wrap items-center gap-3">
        <Input type="search" aria-label="Procurar usuário" placeholder="Procurar por nome ou e-mail" value={q} onChange={(e) => setQ(e.target.value)} className="!w-[320px] max-w-full" />
        <Button variant="primary" icon={Plus} className="sm:ml-auto" onClick={() => setEditing({})}>Novo usuário</Button>
      </div>
      <Panel padded={false} className="overflow-x-auto">
        <table className="list min-w-[860px]">
          <thead><tr><th>Pessoa</th><th>Acesso</th><th>Empresas</th><th>Última entrada</th><th>Desde</th><th aria-label="Ações" /></tr></thead>
          <tbody>
            {list.map((u) => {
              const self = String(u.id) === String(me.id);
              return (
                <tr key={u.id}>
                  <td><strong className="font-semibold">{u.full_name}</strong>{self && <span className="text-ink-2"> (você)</span>}<span className="block text-sm text-ink-2">{u.email}</span></td>
                  <td>{(u.office_id ? OFFICE_ROLE : ROLE)[u.role] ?? u.role} {u.office_name && <span className="block text-sm text-ink-2">{u.office_name}</span>}{Number(u.is_active) === 0 && <Badge tone="neg">Desativado</Badge>}</td>
                  <td className="num whitespace-nowrap">{u.office_id ? 'As do escritório' : linked(u) ? companyOf(u) : u.role === 'SUPER_ADMIN' ? `${u.companies_used}, sem limite` : `${u.companies_used} de ${u.max_companies}`} {full(u) && <Badge tone="warn">No limite</Badge>}</td>
                  <td className="num">{day(u.last_login)}</td><td className="num">{day(u.created_at)}</td>
                  <td><div className="flex justify-end gap-1">{!self && Number(u.is_active) !== 0 && <Button size="sm" icon={LogIn} onClick={() => enter(u)}>Entrar</Button>}{!self && Number(u.is_active) !== 0 && <IconButton size="sm" icon={Link2} label={`Senha nova para ${u.full_name}`} onClick={() => newLink(u)} />}<IconButton size="sm" icon={Pencil} label={`Editar ${u.full_name}`} onClick={() => setEditing(u)} />{!self && <IconButton size="sm" icon={Trash2} label={`Excluir ${u.full_name}`} onClick={() => remove(u)} />}</div></td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </Panel>
      {editing && <UserModal user={editing.id ? editing : null} companies={companies} self={String(editing.id) === String(me.id)} onClose={() => setEditing(null)} onSaved={(name, created) => { setEditing(null); reload(); if (created) setLink({ name, link: created }); else toast.success(`${name} salvo.`); }} />}
      {link && <AccessLink {...link} onClose={() => setLink(null)} />}
    </div>
  );
};

export default UsuariosPage;
