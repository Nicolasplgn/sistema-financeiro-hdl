// Cadastros: o que vale para o sistema todo e muda pouco.
import React from 'react';
import { Outlet } from 'react-router-dom';
import { useSession } from '../../app/SessionContext';
import { Page, PageHeader, SubNav } from '../../components/ui';

const CadastrosLayout = () => {
  const { isAdmin } = useSession();
  const tabs = [
    { to: '/cadastros/empresas', label: 'Empresas' },
    { to: '/cadastros/parceiros', label: 'Clientes e fornecedores' },
    { to: '/cadastros/categorias', label: 'Categorias' },
    { to: '/cadastros/historico', label: 'Histórico' },
    isAdmin && { to: '/cadastros/usuarios', label: 'Usuários' },
  ].filter(Boolean);
  return (
    <Page>
      <div className="space-y-3"><PageHeader title="Cadastros" /><SubNav items={tabs} label="Partes dos cadastros" /></div>
      <Outlet />
    </Page>
  );
};

export default CadastrosLayout;
