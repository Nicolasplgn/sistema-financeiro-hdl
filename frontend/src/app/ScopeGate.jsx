// Só mostra a tela quando há uma empresa (ou grupo, onde vale) escolhida.
import React from 'react';
import { Outlet } from 'react-router-dom';
import { useSession } from './SessionContext';
import { Button, ButtonLink, EmptyState, Loading, Page } from '../components/ui';

const ScopeGate = ({ group = false, children }) => {
  const { companies, scope, groupId, loadingScopes, setScope, scopesError, reloadScopes } = useSession();
  if (loadingScopes) return <Loading label="Abrindo suas empresas…" />;
  if (scopesError) return <Page><EmptyState title="Não consegui abrir suas empresas" description={scopesError} action={<Button variant="primary" onClick={reloadScopes}>Tentar de novo</Button>} /></Page>;
  if (companies.length === 0) {
    return (
      <Page>
        <EmptyState
          title="Cadastre a primeira empresa"
          description="Tudo no sistema é por empresa: o caixa, o resultado e os preços. Com o CNPJ, os dados são preenchidos sozinhos."
          action={<ButtonLink to="/cadastros/empresas?nova=1" variant="primary">Cadastrar empresa</ButtonLink>}
        />
      </Page>
    );
  }
  if (!scope || (groupId && !group)) {
    const options = groupId ? companies.filter((c) => c.group_id === groupId) : companies;
    return (
      <Page>
        <EmptyState
          title={groupId ? 'Escolha uma empresa do grupo' : 'Escolha uma empresa'}
          description={groupId ? 'O grupo soma as empresas no Início, na Análise e nas Projeções. Aqui os dados são de uma empresa por vez.' : 'O que você vê e lança fica ligado à empresa escolhida.'}
          action={options.slice(0, 12).map((c) => <Button key={c.id} onClick={() => setScope({ type: 'company', id: c.id })}>{c.trade_name || c.name}</Button>)}
        />
      </Page>
    );
  }
  return children ?? <Outlet />;
};

export default ScopeGate;
