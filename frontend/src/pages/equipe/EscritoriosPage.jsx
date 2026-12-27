// Os escritórios de contabilidade que assinam o sistema (só quem vende o sistema vê).
import React, { useState } from 'react';
import { Pencil, Plus, Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import http, { errorMessage } from '../../services/http';
import { useSession } from '../../app/SessionContext';
import { useLoad } from '../../hooks/useLoad';
import AccessLink from '../../components/AccessLink';
import { Badge, Button, EmptyState, Field, Figures, IconButton, Input, Loading, LoadError, Modal, Page, PageHeader, Panel, Toggle } from '../../components/ui';
import { useConfirm } from '../../components/ui/useConfirm';
import { formatDoc, plural } from '../../utils/format';
import CnpjField from '../cadastros/CnpjField';

const day = (d) => (d ? new Date(d).toLocaleDateString('pt-BR') : 'nunca');

const OfficeModal = ({ office, onClose, onSaved }) => {
  const [form, setForm] = useState({ name: office?.name ?? '', tax_id: formatDoc(office?.tax_id, ''), max_companies: office?.max_companies ?? 20, extras: office?.extras ?? { precos: true, caixa: true }, is_active: office?.is_active ?? true, admin_name: '', admin_email: '' });
  const [busy, setBusy] = useState(false);
  const set = (patch) => setForm((f) => ({ ...f, ...patch }));
  const edit = Boolean(office?.id);
  const save = async (e) => {
    e.preventDefault();
    setBusy(true);
    try {
      const { data } = edit ? await http.put(`/admin/offices/${office.id}`, form) : await http.post('/admin/offices', form);
      onSaved(form, data.link);
    } catch (err) { toast.error(errorMessage(err)); setBusy(false); }
  };
  return (
    <Modal open onClose={onClose} title={edit ? `Editar ${office.name}` : 'Novo escritório'} footer={<><Button onClick={onClose}>Cancelar</Button><Button variant="primary" type="submit" form="escritorio" loading={busy}>{edit ? 'Salvar' : 'Criar escritório'}</Button></>}>
      <form id="escritorio" onSubmit={save} className="space-y-5" autoComplete="off">
        <div className="space-y-4">
          <CnpjField value={form.tax_id} onChange={(tax_id) => set({ tax_id })} hint="A busca preenche o nome." onFound={(d) => set({ tax_id: formatDoc(d.taxId), name: d.tradeName || d.name })} />
          <Field label="Nome do escritório"><Input required maxLength={150} value={form.name} onChange={(e) => set({ name: e.target.value })} /></Field>
          <Field label="Quantas empresas pode ter" hint={edit ? `Usa ${office.companies_used} hoje.` : 'É o tamanho do plano. Dá para mudar depois.'}><Input required type="number" min="1" max="9999" value={form.max_companies} onChange={(e) => set({ max_companies: e.target.value })} /></Field>
        </div>
        <fieldset className="space-y-3">
          <legend className="font-semibold mb-2">Extras do plano</legend>
          <Toggle checked={form.extras.precos} onChange={(precos) => set({ extras: { ...form.extras, precos } })} label="Preços" description="Preço de venda a partir da ficha técnica, das despesas e dos impostos." />
          <Toggle checked={form.extras.caixa} onChange={(caixa) => set({ extras: { ...form.extras, caixa } })} label="Caixa" description="Contas a pagar e a receber, bancos e previsão." />
        </fieldset>
        {!edit && (
          <fieldset className="space-y-4">
            <legend className="font-semibold mb-2">Quem administra o escritório</legend>
            <Field label="Nome"><Input required maxLength={150} value={form.admin_name} onChange={(e) => set({ admin_name: e.target.value })} /></Field>
            <Field label="E-mail" hint="Você recebe um link para mandar. A senha, a pessoa mesma cria."><Input required type="email" value={form.admin_email} onChange={(e) => set({ admin_email: e.target.value })} /></Field>
          </fieldset>
        )}
        {edit && <Toggle checked={form.is_active} onChange={(is_active) => set({ is_active })} label="Assinatura ativa" description="Desligada, ninguém do escritório nem os clientes dele entram. Os dados continuam guardados." />}
      </form>
    </Modal>
  );
};

const EscritoriosPage = () => {
  const { reloadScopes } = useSession();
  const { data, error, reload } = useLoad('/admin/offices');
  const [editing, setEditing] = useState(null);
  const [link, setLink] = useState(null);
  const [confirm, confirmDialog] = useConfirm();
  if (error && !data) return <Page><LoadError onRetry={reload}>{error}</LoadError></Page>;
  if (!data) return <Loading />;
  const remove = async (o) => {
    if (!await confirm({ title: `Excluir ${o.name}?`, description: `Os acessos da equipe (${o.team}) são apagados. Só dá para excluir um escritório sem empresas; para suspender, desative a assinatura na edição.`, confirmLabel: 'Excluir escritório', danger: true })) return;
    try { await http.delete(`/admin/offices/${o.id}`); toast.success(`${o.name} excluído.`); reload(); } catch (e) { toast.error(errorMessage(e)); }
  };
  const total = (key) => data.reduce((a, o) => a + o[key], 0);
  return (
    <Page>
      {confirmDialog}
      <PageHeader title="Escritórios" description="As contabilidades que usam o Razão Clara com os clientes delas." actions={<Button variant="primary" icon={Plus} onClick={() => setEditing({})}>Novo escritório</Button>} />
      {data.length === 0 ? <EmptyState title="Nenhum escritório ainda" description="Crie o escritório e mande o link de convite. Ele cadastra os clientes, envia os balancetes e dá acesso a cada empresa." /> : (
        <>
          <Figures items={[{ label: 'Escritórios ativos', value: data.filter((o) => o.is_active).length }, { label: 'Empresas dos escritórios', value: total('companies_used') }, { label: 'Acessos de clientes', value: total('client_logins') }]} />
          <Panel padded={false} className="overflow-x-auto">
            <table className="list min-w-[820px]">
              <thead><tr><th>Escritório</th><th>Empresas</th><th>Equipe</th><th>Clientes com acesso</th><th>Extras</th><th>Última entrada</th><th aria-label="Ações" /></tr></thead>
              <tbody>
                {data.map((o) => (
                  <tr key={o.id}>
                    <td><strong className="font-semibold">{o.name}</strong> {!o.is_active && <Badge tone="neg">Suspenso</Badge>}<span className="block text-sm text-ink-2 num">{formatDoc(o.tax_id)}</span></td>
                    <td className="num whitespace-nowrap">{o.companies_used} de {o.max_companies} {o.companies_used >= o.max_companies && <Badge tone="warn">No limite</Badge>}</td>
                    <td className="num">{plural(o.team, 'pessoa', 'pessoas')}</td><td className="num">{o.client_logins}</td>
                    <td>{[o.extras.precos && 'Preços', o.extras.caixa && 'Caixa'].filter(Boolean).join(' e ') || 'Nenhum'}</td>
                    <td className="num">{day(o.last_login)}</td>
                    <td><div className="flex justify-end gap-1"><IconButton size="sm" icon={Pencil} label={`Editar ${o.name}`} onClick={() => setEditing(o)} /><IconButton size="sm" variant="danger" icon={Trash2} label={`Excluir ${o.name}`} onClick={() => remove(o)} /></div></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </Panel>
          <p className="text-sm text-ink-2">Para trocar a senha de alguém de um escritório, use Cadastros {'>'} Usuários.</p>
        </>
      )}
      {editing && <OfficeModal office={editing.id ? editing : null} onClose={() => setEditing(null)} onSaved={(form, created) => { setEditing(null); reload(); reloadScopes(); if (created) setLink({ name: form.admin_name, link: created }); else toast.success(`${form.name} salvo.`); }} />}
      {link && <AccessLink {...link} onClose={() => setLink(null)} />}
    </Page>
  );
};

export default EscritoriosPage;
