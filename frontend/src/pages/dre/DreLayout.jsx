// DRE: o resultado de um mês, trimestre ou ano e os meses que o formam.
import React from 'react';
import { Outlet, useLocation } from 'react-router-dom';
import { Page, PageHeader, SubNav } from '../../components/ui';

const TABS = [{ to: '/dre', label: 'DRE', end: true }, { to: '/dre/meses', label: 'Meses' }];

const DreLayout = () => {
  const dre = useLocation().pathname.replace(/\/$/, '') === '/dre';
  return (
    <Page wide={dre}>
      <div className="space-y-3 print:hidden"><PageHeader title="DRE" /><SubNav items={TABS} label="Partes da DRE" /></div>
      <Outlet />
    </Page>
  );
};

export default DreLayout;
