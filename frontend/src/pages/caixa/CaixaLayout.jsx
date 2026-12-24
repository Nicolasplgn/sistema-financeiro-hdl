// Caixa: o que há para pagar e receber, o que já se moveu, o que vem pela frente e os bancos.
import React, { useCallback } from 'react';
import { Outlet } from 'react-router-dom';
import { useSession } from '../../app/SessionContext';
import { useLoad } from '../../hooks/useLoad';
import { Loading, LoadError, Page, PageHeader, SubNav } from '../../components/ui';

const TABS = [
  { to: '/caixa', label: 'A pagar e a receber', end: true },
  { to: '/caixa/extrato', label: 'Extrato' },
  { to: '/caixa/previsao', label: 'Previsão' },
  { to: '/caixa/bancos', label: 'Bancos' },
];

const CaixaLayout = () => {
  const { companyId } = useSession();
  const cash = useLoad('/cash', { companyId });
  const banks = useLoad('/banks', { companyId });
  const partners = useLoad('/partners', { companyId });
  const categories = useLoad('/categories');
  const lines = useLoad('/dre-lines');
  const all = [cash, banks, partners, categories, lines];
  const error = all.find((l) => l.error && !l.data)?.error;
  const ready = all.every((l) => l.data);
  const [reloadCash, reloadBanks, reloadPartners] = [cash.reload, banks.reload, partners.reload];
  const refresh = useCallback(() => { reloadCash(); reloadBanks(); reloadPartners(); }, [reloadCash, reloadBanks, reloadPartners]);

  return (
    <Page>
      <div className="space-y-3 print:hidden"><PageHeader title="Caixa" /><SubNav items={TABS} label="Partes do caixa" /></div>
      {error ? <LoadError onRetry={() => all.forEach((l) => l.reload())}>{error}</LoadError> : !ready ? <Loading label="Abrindo o caixa…" /> : (
        <Outlet key={companyId} context={{ companyId, cash: cash.data, banks: banks.data, partners: partners.data, categories: categories.data, lines: lines.data, refresh }} />
      )}
    </Page>
  );
};

export default CaixaLayout;
