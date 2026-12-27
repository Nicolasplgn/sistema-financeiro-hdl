// Tudo o que entra por planilha num lugar só: o balancete ou a DRE do mês e os cadastros.
import React, { useRef, useState } from 'react';
import { ChevronDown, Download, Upload } from 'lucide-react';
import { Link } from 'react-router-dom';
import { toast } from 'sonner';
import http, { errorMessage } from '../../services/http';
import { useSession } from '../../app/SessionContext';
import { useLoad } from '../../hooks/useLoad';
import { Badge, Button, ButtonLink, Loading, LoadError, Page, PageHeader, Panel, Section } from '../../components/ui';
import Menu, { MenuItem } from '../../components/ui/Menu';
import ExportHelp from '../../components/import/ExportHelp';
import ImportInbox from '../../components/import/ImportInbox';
import { brl0, monthName } from '../../utils/format';
import SheetModal from './SheetModal';

const ON_SCREEN = { empresas: '/cadastros/empresas', parceiros: '/cadastros/parceiros', custos: '/precos/custos', fichas: '/precos/fichas', contas: '/caixa' };
const EXTRA = { precos: 'Preços', caixa: 'Caixa' };
const when = (v) => new Date(v).toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit', year: 'numeric' });

const Months = ({ company, companies, last, onSaved }) => {
  const [done, setDone] = useState(null);
  const [busy, setBusy] = useState(false);
  const name = company && (company.trade_name || company.name);
  const year = new Date().getMonth() === 0 ? new Date().getFullYear() - 1 : new Date().getFullYear();
  const model = async (y) => {
    setBusy(true);
    try {
      const [{ data: lines }, { downloadDreModel }] = await Promise.all([http.get('/dre-lines'), import('./template')]);
      await downloadDreModel({ lines, company, year: y });
    } catch (e) { toast.error(errorMessage(e, 'Não consegui montar o modelo.')); } finally { setBusy(false); }
  };
  if (company && !company.can_write) {
    return <Section title="Balancete ou DRE" description="Quem envia os meses é a sua contabilidade. Se faltar algum, peça na tela da DRE."><ButtonLink to="/dre">Abrir a DRE</ButtonLink></Section>;
  }
  return (
    <Section title="Balancete ou DRE" description={company ? `Os meses de ${name}. Um arquivo do sistema contábil ou o nosso modelo preenchido.` : 'O CNPJ do arquivo diz de que empresa é cada um.'}>
      <div className="space-y-4">
        <ImportInbox
          company={company} companies={companies}
          title={company ? `Solte aqui os balancetes ou a DRE de ${name}` : 'Solte aqui os balancetes ou as DREs, de um ou vários meses'}
          hint="Em Excel ou CSV, um ou vários meses de uma vez. Você confere antes de gravar."
          onSaved={(r) => { setDone(r); onSaved(); }}
        />
        {company && done && <Panel className="flex flex-wrap items-center justify-between gap-3"><p>{monthName(done.mes, { capital: true })} está na DRE, com receita líquida de {brl0(done.receita_liquida)}.</p><ButtonLink to={`/dre?ano=${done.mes.slice(0, 4)}&ver=mes&p=${Number(done.mes.slice(5))}`} variant="primary">Ver a DRE</ButtonLink></Panel>}
        {company && (
          <div className="flex flex-wrap items-center gap-2">
            <Menu trigger={({ toggle, props }) => <Button icon={Download} loading={busy} onClick={toggle} {...props}>Baixar modelo da DRE <ChevronDown size={14} /></Button>}>
              {(close) => [year + 1, year, year - 1].map((y) => <MenuItem key={y} onClick={() => { close(); model(y); }}>Modelo de {y}</MenuItem>)}
            </Menu>
            <ButtonLink to="/dre/meses">Digitar um mês na tela</ButtonLink>
            {last && <span className="text-sm text-ink-2">Último envio: {last.arquivo}, em {when(last.quando)}{last.quem ? `, por ${last.quem}` : ''}.</span>}
          </div>
        )}
        <Panel><ExportHelp key={company?.id ?? 'todas'} system={company?.accounting_system} /></Panel>
      </div>
    </Section>
  );
};

const PlanilhasPage = () => {
  const { company, companyId, companies, loadingScopes, reloadScopes, scopesError } = useSession();
  const { data, error, reload } = useLoad(loadingScopes ? null : '/sheets', companyId ? { companyId } : {});
  const [sending, setSending] = useState(null); // { kind, file }
  const [busy, setBusy] = useState(null);
  const input = useRef(null);
  const chosen = useRef(null);
  if (scopesError || (error && !data)) return <Page><LoadError onRetry={scopesError ? reloadScopes : reload}>{scopesError || error}</LoadError></Page>;
  if (!data) return <Loading />;

  const writable = companies.filter((c) => c.can_write);
  const download = async (kind, filled) => {
    setBusy(kind.id);
    try {
      const [{ data: model }, { downloadModel }] = await Promise.all([
        http.get(`/sheets/${kind.id}/model`, { params: { companyId: kind.scope === 'company' ? companyId : undefined, filled: filled ? '1' : undefined } }), import('./template'),
      ]);
      await downloadModel(model);
    } catch (e) { toast.error(errorMessage(e, 'Não consegui montar o modelo.')); } finally { setBusy(null); }
  };
  const pick = (kind) => { chosen.current = kind; input.current.click(); };

  return (
    <Page>
      <PageHeader title="Planilhas" description="Cadastre do jeito que preferir: pela planilha ou na tela. Os dois gravam no mesmo lugar." />
      {(company || writable.length > 0) && <Months key={companyId ?? 'todas'} company={company} companies={writable} last={data.meses.ultimo} onSaved={reload} />}
      {data.tipos.length > 0 && (
        <Section title="Cadastros" description="Baixe o modelo, preencha e envie. Antes de gravar, você vê o que muda, linha por linha.">
          <input ref={input} type="file" className="sr-only" tabIndex={-1} aria-hidden="true" accept=".xlsx,.xls,.csv" onChange={(e) => { const [file] = e.target.files; e.target.value = ''; if (file) setSending({ kind: chosen.current, file }); }} />
          <Panel padded={false} className="overflow-x-auto">
            <table className="list min-w-[860px]">
              <thead><tr><th>O que cadastrar</th><th>Último envio</th><th>Pela planilha</th><th>No sistema</th></tr></thead>
              <tbody>
                {data.tipos.map((k) => {
                  const needsCompany = k.scope === 'company' && !companyId;
                  return (
                    <tr key={k.id}>
                      <td className="max-w-[360px]"><strong className="font-semibold">{k.label}</strong> {k.extra && <Badge>Extra {EXTRA[k.extra]}</Badge>}<span className="block text-sm text-ink-2">{k.about}</span></td>
                      <td className="text-sm">{k.ultimo ? <>{when(k.ultimo.quando)}<span className="block text-ink-2">{k.ultimo.detalhe}</span></> : <span className="text-ink-2">Nenhum</span>}</td>
                      <td>
                        {needsCompany ? <span className="text-sm text-ink-2">Escolha uma empresa no menu.</span> : !k.ligado ? <span className="text-sm text-ink-2">O extra está desligado nesta empresa.</span> : (
                          <div className="flex gap-1.5">
                            {k.id === 'contas' ? <Button size="sm" icon={Download} loading={busy === k.id} onClick={() => download(k, false)}>Baixar modelo</Button> : (
                              <Menu trigger={({ toggle, props }) => <Button size="sm" icon={Download} loading={busy === k.id} onClick={toggle} {...props}>Baixar modelo <ChevronDown size={14} /></Button>}>
                                {(close) => <><MenuItem onClick={() => { close(); download(k, false); }}>Em branco</MenuItem><MenuItem onClick={() => { close(); download(k, true); }}>Com o que já está cadastrado</MenuItem></>}
                              </Menu>
                            )}
                            <Button size="sm" icon={Upload} onClick={() => pick(k)}>Enviar</Button>
                          </div>
                        )}
                      </td>
                      <td>{!needsCompany && k.ligado && <Link to={ON_SCREEN[k.id]} className="font-semibold underline underline-offset-4">Cadastrar</Link>}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </Panel>
        </Section>
      )}
      {sending && <SheetModal {...sending} companyId={companyId} onClose={() => setSending(null)} onSaved={(text) => { setSending(null); toast.success(text); reload(); if (sending.kind.id === 'empresas') reloadScopes(); }} />}
    </Page>
  );
};

export default PlanilhasPage;
