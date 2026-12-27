// Preços: carrega o cadastro de preços da empresa uma vez e divide com as
// abas. As contas são do servidor (backend/services/pricing/engine.js),
// conferidas contra as planilhas de markup.
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Outlet, useLocation, useParams } from 'react-router-dom';
import { FileSpreadsheet } from 'lucide-react';
import { toast } from 'sonner';
import http, { errorMessage } from '../../services/http';
import { useSession } from '../../app/SessionContext';
import { createQueue } from '../../utils/queue';
import { Alert, Button, ButtonLink, Loading, LoadError, Page, PageHeader, SubNav } from '../../components/ui';
import { brl, monthLabel } from '../../utils/format';
import ImportPlanilhasModal from './ImportPlanilhasModal';

const PARTS = {
  painel: '/pricing/painel',
  fixed: '/fixed-expenses',
  payroll: '/payroll',
  prolabore: '/prolabore',
  materials: '/materials-full',
};

const TABS = [
  { to: '/precos', label: 'Preços', end: true },
  { to: '/precos/custos', label: 'Custos da estrutura' },
  { to: '/precos/canais', label: 'Canais e rateio' },
  { to: '/precos/fichas', label: 'Fichas técnicas' },
  { to: '/precos/dre', label: 'Preço e DRE' },
];

const Workspace = ({ companyId }) => {
  const [data, setData] = useState(null);
  const [error, setError] = useState(null);
  const [importOpen, setImportOpen] = useState(false);
  const [version, setVersion] = useState(0);

  const fetchParts = useCallback(async (parts) => {
    const loaded = await Promise.all(parts.map((p) => http.get(PARTS[p], { params: { companyId } }).then((r) => [p, r.data])));
    return Object.fromEntries(loaded);
  }, [companyId]);

  useEffect(() => {
    let alive = true;
    fetchParts(Object.keys(PARTS))
      .then((d) => { if (alive) { setData(d); setError(null); } })
      .catch((e) => { if (alive) setError(errorMessage(e, 'Não foi possível abrir os preços.')); });
    return () => { alive = false; };
  }, [fetchParts, version]);

  const reload = useCallback(async (parts = Object.keys(PARTS)) => {
    const fresh = await fetchParts(parts);
    setData((d) => ({ ...d, ...fresh }));
  }, [fetchParts]);

  const [enqueue] = useState(createQueue);

  /** Grava algo e atualiza as partes afetadas. Devolve a resposta, ou undefined se falhou. */
  const run = useCallback((action, parts = ['painel'], successText) => enqueue(async () => {
    try {
      const result = await action();
      await reload(parts);
      if (successText) toast.success(successText);
      return result ?? true;
    } catch (e) {
      toast.error(errorMessage(e));
      return undefined;
    }
  }), [enqueue, reload]);

  /** Grava campos do painel (canais, produtos, faixas, parâmetros). */
  const savePainel = useCallback((body, successText) => enqueue(async () => {
    try {
      const res = await http.put('/pricing/painel', { company_id: companyId, ...body });
      setData((d) => ({ ...d, painel: res.data }));
      if (body.parametros) await reload(['payroll']);
      if (successText) toast.success(successText);
      return res.data;
    } catch (e) {
      toast.error(errorMessage(e, 'Não foi possível gravar.'));
      return undefined;
    }
  }), [companyId, enqueue, reload]);

  // Um preço aberto (/precos/13/9) também é da primeira aba.
  const { channelId } = useParams();
  const { pathname } = useLocation();
  const fromDre = data?.painel.despesas_da_dre;
  const tabs = TABS.map((t) => (t.end ? { ...t, active: Boolean(channelId) } : t));

  const ctx = useMemo(() => (data ? { companyId, ...data, reload, enqueue, run, savePainel, openImport: () => setImportOpen(true) } : null), [companyId, data, reload, enqueue, run, savePainel]);

  return (
    <Page>
      <div className="space-y-3">
        <PageHeader
          title="Preços"
          actions={<Button edits icon={FileSpreadsheet} onClick={() => setImportOpen(true)}>Carregar planilhas</Button>}
        />
        <SubNav items={tabs} label="Partes do preço" />
      </div>
      {fromDre && pathname !== '/precos/dre' && (
        <Alert action={<ButtonLink size="sm" to="/precos/dre">Ver ou trocar</ButtonLink>}>Os preços estão usando as despesas da DRE, {brl(fromDre.outras + fromDre.pessoal)} por mês na média de {monthLabel(fromDre.de)} a {monthLabel(fromDre.ate)}. Os custos cadastrados ficam guardados, sem entrar na conta.</Alert>
      )}
      {error && !data ? <LoadError onRetry={() => setVersion((v) => v + 1)}>{error}</LoadError> : ctx ? <Outlet context={ctx} /> : <Loading label="Abrindo os preços…" />}
      <ImportPlanilhasModal
        open={importOpen}
        onClose={() => setImportOpen(false)}
        companyId={companyId}
        onDone={async (text) => { setImportOpen(false); await reload(); toast.success(text, { duration: 10000 }); }}
      />
    </Page>
  );
};

const PrecosLayout = () => {
  const { companyId } = useSession();
  return <Workspace key={companyId} companyId={companyId} />;
};

export default PrecosLayout;
