// Resultado: DRE, meses, análise do período, saúde e projeções.
import React from 'react';
import { Outlet, useLocation } from 'react-router-dom';
import { Page, PageHeader, SubNav } from '../../components/ui';

const TABS = [
  { to: '/resultado', label: 'DRE', end: true },
  { to: '/resultado/meses', label: 'Meses' },
  { to: '/resultado/analise', label: 'Análise' },
  { to: '/resultado/saude', label: 'Saúde e meta' },
  { to: '/resultado/projecoes', label: 'Projeções' },
];

const ResultadoLayout = () => {
  const dre = useLocation().pathname.replace(/\/$/, '') === '/resultado';
  return (
    <Page wide={dre}>
      <div className="space-y-3 print:hidden"><PageHeader title="Resultado" /><SubNav items={TABS} label="Partes do resultado" /></div>
      <Outlet />
    </Page>
  );
};

export default ResultadoLayout;
