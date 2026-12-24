// Histórico: quem fez o quê e quando.
import React, { useEffect, useState } from 'react';
import { useSession } from '../../app/SessionContext';
import { useLoad } from '../../hooks/useLoad';
import { Button, EmptyState, Field, Input, Loading, LoadError, Panel, Section } from '../../components/ui';
import { plural } from '../../utils/format';

const LABEL = {
  LOGIN: 'Entrou', SENHA_ALTERADA: 'Trocou a senha', ACESSO_COMO: 'Entrou em outra conta',
  AVISO_CONFERIDO: 'Aviso conferido', CANAL_CRIADO: 'Canal criado', CANAL_EXCLUIDO: 'Canal excluído', CUSTO_EXCLUIDO: 'Custo fixo excluído',
  EMPRESA_EXCLUIDA: 'Empresa excluída', FOLHA_EXCLUIDA: 'Pessoa tirada da folha', GRUPO_EXCLUIDO: 'Grupo excluído', CATEGORIA_EXCLUIDA: 'Categoria excluída',
  IMPORTACAO_BALANCETE: 'Balancete importado', IMPORTACAO_DRE: 'DRE importada', IMPORTACAO_PLANILHAS: 'Planilhas importadas',
  MES_SALVO: 'Mês salvo', MES_COPIADO: 'Mês copiado', MES_EXCLUIDO: 'Mês excluído', META_DEFINIDA: 'Meta definida', META_REMOVIDA: 'Meta removida',
  MODELO_EXCLUIDO: 'Modelo excluído', PAINEL_RATEIO: 'Canais e rateio', PARCEIRO_CRIADO: 'Cadastro criado', PARCEIRO_EXCLUIDO: 'Cadastro excluído',
  PROLABORE_EXCLUIDO: 'Pró-labore excluído', USUARIO_CRIADO: 'Usuário criado', USUARIO_ALTERADO: 'Usuário alterado', USUARIO_EXCLUIDO: 'Usuário excluído',
};
/** "EMPRESA_CRIADA" → "Empresa criada" */
const actionName = (a) => LABEL[a] ?? String(a || 'Ação').toLowerCase().replace(/_/g, ' ').replace(/^./, (c) => c.toUpperCase());

const HistoricoPage = () => {
  const { isAdmin } = useSession();
  const [filter, setFilter] = useState({ q: '', from: '', to: '' });
  const [applied, setApplied] = useState(filter);
  // Espera a pessoa parar de digitar antes de buscar.
  useEffect(() => { const t = setTimeout(() => setApplied(filter), 350); return () => clearTimeout(t); }, [filter]);
  const { data, error, reload } = useLoad('/audit-logs', applied);
  const set = (patch) => setFilter((f) => ({ ...f, ...patch }));
  const days = new Map();
  (data ?? []).forEach((l) => {
    const key = new Date(l.timestamp).toDateString();
    if (!days.has(key)) days.set(key, []);
    days.get(key).push(l);
  });
  const dirty = filter.q || filter.from || filter.to;
  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end gap-3">
        <Field label="Procurar" className="w-[300px] max-w-full"><Input type="search" placeholder={isAdmin ? 'Pessoa, empresa ou assunto' : 'Empresa ou assunto'} value={filter.q} onChange={(e) => set({ q: e.target.value })} /></Field>
        <Field label="De"><Input type="date" value={filter.from} onChange={(e) => set({ from: e.target.value })} /></Field>
        <Field label="Até"><Input type="date" value={filter.to} onChange={(e) => set({ to: e.target.value })} /></Field>
        {dirty && <Button variant="ghost" className="!h-11" onClick={() => setFilter({ q: '', from: '', to: '' })}>Limpar</Button>}
      </div>
      {error && !data ? <LoadError onRetry={reload}>{error}</LoadError> : !data ? <Loading /> : data.length === 0 ? <EmptyState title="Nada registrado" description={dirty ? 'Tente outro período ou outra palavra.' : 'As próximas ações aparecem aqui.'} /> : (
        <>
          {[...days].map(([day, items]) => (
            <Section key={day} title={new Date(items[0].timestamp).toLocaleDateString('pt-BR', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }).replace(/^./, (c) => c.toUpperCase())}>
              <Panel padded={false} className="overflow-x-auto">
                <table className="list min-w-[680px]">
                  <thead className="sr-only"><tr><th>Hora</th><th>Ação</th><th>Detalhe</th><th>Quem</th></tr></thead>
                  <tbody>{items.map((l) => <tr key={l.id}><td className="num text-ink-2 w-[70px]">{new Date(l.timestamp).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}</td><td className="font-semibold w-[220px]">{actionName(l.action)}</td><td className="break-words">{l.details}</td><td className="text-ink-2 w-[180px]">{l.user_name || 'Sistema'}</td></tr>)}</tbody>
                </table>
              </Panel>
            </Section>
          ))}
          <p className="text-sm text-ink-2">{data.length >= 500 ? 'Mostrando as 500 ações mais recentes. Use as datas para ver as anteriores.' : plural(data.length, 'ação', 'ações')}</p>
        </>
      )}
    </div>
  );
};

export default HistoricoPage;
