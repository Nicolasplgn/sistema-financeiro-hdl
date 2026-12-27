// Análise: o resumo do ano, um período livre, a saúde da empresa e as projeções.
import React from 'react';
import { Outlet } from 'react-router-dom';
import { Page, PageHeader, SubNav } from '../../components/ui';

const TABS = [
  { to: '/analise', label: 'Resumo', end: true },
  { to: '/analise/periodo', label: 'Período' },
  { to: '/analise/saude', label: 'Saúde e meta' },
  { to: '/analise/projecoes', label: 'Projeções' },
];

const AnaliseLayout = () => (
  <Page>
    <div className="space-y-3 print:hidden"><PageHeader title="Análise" /><SubNav items={TABS} label="Partes da análise" /></div>
    <Outlet />
  </Page>
);

export default AnaliseLayout;
