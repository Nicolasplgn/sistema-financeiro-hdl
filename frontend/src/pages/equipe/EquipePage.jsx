// Quem entra no sistema: a equipe do escritório e o acesso de cada cliente.
import React, { useState } from 'react';
import { Link2, Pencil, Plus, Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import http, { errorMessage } from '../../services/http';
import { useSession } from '../../app/SessionContext';
import { useLoad } from '../../hooks/useLoad';
import AccessLink from '../../components/AccessLink';
import { Badge, Button, Field, IconButton, Input, Loading, LoadError, Modal, Page, PageHeader, Panel, Section, Select, Toggle } from '../../components/ui';
import { useConfirm } from '../../components/ui/useConfirm';
import { plural } from '../../utils/format';

const TEAM = { ADMIN: 'Administrador', EQUIPE: 'Equipe' };
const CLIENT = { CLIENTE: 'Só consulta', CLIENTE_EDITA: 'Consulta e cadastros' };
const HINT = {
  ADMIN: 'Vê todos os clientes, lança os meses e cuida da equipe e dos acessos.',
  EQUIPE: 'Vê todos os clientes e lança os meses. Não mexe nos acessos.',
  CLIENTE: 'Vê a DRE da empresa dele e pede os meses que faltam. Não altera nada.',
  CLIENTE_EDITA: 'Além de ver, usa Preços, Caixa e os cadastros da empresa dele. Os meses da contabilidade continuam só com o escritório.',
};
const day = (d) => (d ? new Date(d).toLocaleDateString('pt-BR') : 'Ainda não entrou');

const PersonModal = ({ person, team, companies, self, onClose, onSaved }) => {
  const kinds = team ? TEAM : CLIENT;
  const [form, setForm] = useState({ full_name: person?.full_name ?? '', email: person?.email ?? '', tipo: person?.tipo ?? (team ? 'EQUIPE' : 'CLIENTE'), company_id: person?.company_id ?? '', is_active: person?.is_active ?? true });
  const [busy, setBusy] = useState(false);
  const set = (patch) => setForm((f) => ({ ...f, ...patch }));
  const edit = Boolean(person?.id);
  const save = async (e) => {
    e.preventDefault();
    setBusy(true);
    try {
      const { data } = edit ? await http.put(`/office/people/${person.id}`, form) : await http.post('/office/people', form);
      onSaved(form.full_name, data.link);
    } catch (err) { toast.error(errorMessage(err)); setBusy(false); }
  };
  return (
    <Modal open onClose={onClose} title={edit ? `Editar ${person.full_name}` : team ? 'Convidar para a equipe' : 'Dar acesso a um cliente'} footer={<><Button onClick={onClose}>Cancelar</Button><Button variant="primary" type="submit" form="pessoa" loading={busy}>{edit ? 'Salvar' : 'Criar convite'}</Button></>}>
      <form id="pessoa" onSubmit={save} className="space-y-4" autoComplete="off">
        {!team && <Field label="Empresa"><Select required value={form.company_id} onChange={(e) => set({ company_id: e.target.value })}><option value="">Escolha</option>{companies.map((c) => <option key={c.id} value={c.id}>{c.trade_name || c.name}</option>)}</Select></Field>}
        <Field label="Nome"><Input required maxLength={150} value={form.full_name} onChange={(e) => set({ full_name: e.target.value })} /></Field>
        <Field label="E-mail" hint={edit ? 'O e-mail não muda depois de criado.' : 'É com ele que a pessoa entra. A senha, ela mesma cria.'}><Input required type="email" disabled={edit} value={form.email} onChange={(e) => set({ email: e.target.value })} /></Field>
        <Field label="O que pode fazer" hint={HINT[form.tipo]}><Select disabled={self} value={form.tipo} onChange={(e) => set({ tipo: e.target.value })}>{Object.entries(kinds).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</Select></Field>
        {edit && !self && <Toggle checked={form.is_active} onChange={(is_active) => set({ is_active })} label="Acesso ativo" description="Desligado, a pessoa não entra. Nada do que ela fez é apagado." />}
      </form>
    </Modal>
  );
};

const PeopleTable = ({ rows, team, me, onEdit, onLink, onRemove }) => (
  <Panel padded={false} className="overflow-x-auto">
    <table className="list min-w-[760px]">
      <thead><tr><th>Pessoa</th>{!team && <th>Empresa</th>}<th>Pode</th><th>Última entrada</th><th aria-label="Ações" /></tr></thead>
      <tbody>
        {rows.map((p) => {
          const self = String(p.id) === String(me.id);
          return (
            <tr key={p.id}>
              <td><strong className="font-semibold">{p.full_name}</strong>{self && <span className="text-ink-2"> (você)</span>}<span className="block text-sm text-ink-2">{p.email}</span></td>
              {!team && <td>{p.company_name}</td>}
              <td>{(team ? TEAM : CLIENT)[p.tipo]}</td>
              <td className="num">{!p.is_active ? <Badge tone="neg">Desativado</Badge> : p.last_login ? day(p.last_login) : p.invited ? <Badge tone="warn">Convite aberto</Badge> : <Badge>Convite vencido</Badge>}</td>
              <td><div className="flex justify-end gap-1">
                {p.is_active && !self && <Button size="sm" icon={Link2} onClick={() => onLink(p)}>{p.last_login ? 'Senha nova' : 'Novo convite'}</Button>}
                <IconButton size="sm" icon={Pencil} label={`Editar ${p.full_name}`} onClick={() => onEdit(p)} />
                {!self && <IconButton size="sm" variant="danger" icon={Trash2} label={`Excluir ${p.full_name}`} onClick={() => onRemove(p)} />}
              </div></td>
            </tr>
          );
        })}
      </tbody>
    </table>
  </Panel>
);

const EquipePage = () => {
  const { user, companies } = useSession();
  const office = useLoad('/office');
  const { data, error, reload } = useLoad('/office/people');
  const [editing, setEditing] = useState(null); // { team, person? }
  const [link, setLink] = useState(null);
  const [query, setQuery] = useState('');
  const [confirm, confirmDialog] = useConfirm();
  if (error && !data) return <Page><LoadError onRetry={reload}>{error}</LoadError></Page>;
  if (!data) return <Loading />;

  const team = data.filter((p) => TEAM[p.tipo]);
  const clients = data.filter((p) => CLIENT[p.tipo]);
  const q = query.trim().toLowerCase();
  const found = clients.filter((p) => !q || `${p.full_name} ${p.email} ${p.company_name}`.toLowerCase().includes(q));
  const without = companies.filter((c) => c.office_id && !clients.some((p) => String(p.company_id) === String(c.id)));

  const newLink = async (p) => {
    if (p.last_login && !await confirm({ title: `Gerar uma senha nova para ${p.full_name}?`, description: 'A senha atual continua valendo até a pessoa abrir o link e criar outra.', confirmLabel: 'Gerar link' })) return;
    try { setLink({ name: p.full_name, link: (await http.post(`/office/people/${p.id}/link`)).data }); reload(); } catch (e) { toast.error(errorMessage(e)); }
  };
  const remove = async (p) => {
    if (!await confirm({ title: `Excluir ${p.full_name}?`, description: 'A pessoa perde o acesso na hora. As empresas e tudo o que ela lançou continuam. Para só bloquear a entrada, desative na edição.', confirmLabel: 'Excluir acesso', danger: true })) return;
    try { await http.delete(`/office/people/${p.id}`); toast.success(`Acesso de ${p.full_name} excluído.`); reload(); } catch (e) { toast.error(errorMessage(e)); }
  };
  const table = { me: user, onLink: newLink, onRemove: remove };

  return (
    <Page>
      {confirmDialog}
      <PageHeader title="Equipe e acessos" description={office.data ? `${office.data.name}. Usa ${office.data.companies_used} de ${plural(office.data.max_companies, 'empresa', 'empresas')} do plano.` : undefined} />
      <Section title="Equipe do escritório" description="Vê todos os clientes." actions={<Button variant="primary" icon={Plus} onClick={() => setEditing({ team: true })}>Convidar</Button>}>
        <PeopleTable rows={team} team onEdit={(person) => setEditing({ team: true, person })} {...table} />
      </Section>
      <Section title="Acessos dos clientes" description="Cada pessoa vê só a empresa dela." actions={<Button icon={Plus} disabled={companies.length === 0} onClick={() => setEditing({ team: false })}>Dar acesso</Button>}>
        {clients.length > 8 && <Input type="search" aria-label="Procurar acesso" placeholder="Procurar por nome, e-mail ou empresa" value={query} onChange={(e) => setQuery(e.target.value)} className="!max-w-[360px] mb-3" />}
        {clients.length === 0 ? <p className="text-ink-2">Nenhum cliente entra no sistema ainda. Dê acesso para ele ver a própria DRE e pedir os meses por aqui.</p> : <PeopleTable rows={found} onEdit={(person) => setEditing({ team: false, person })} {...table} />}
        {clients.length > 0 && without.length > 0 && <p className="mt-3 text-sm text-ink-2">Ainda sem acesso: {without.slice(0, 6).map((c) => c.trade_name || c.name).join(', ')}{without.length > 6 && ` e mais ${without.length - 6}`}.</p>}
      </Section>
      {editing && <PersonModal {...editing} companies={companies} self={String(editing.person?.id) === String(user.id)} onClose={() => setEditing(null)} onSaved={(name, created) => { setEditing(null); reload(); if (created) setLink({ name, link: created }); else toast.success(`${name} salvo.`); }} />}
      {link && <AccessLink {...link} onClose={() => setLink(null)} />}
    </Page>
  );
};

export default EquipePage;
