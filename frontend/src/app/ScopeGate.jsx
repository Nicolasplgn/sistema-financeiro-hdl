// Só mostra a tela quando há uma empresa (ou grupo, onde vale) escolhida e, nos extras, se ele está ligado nela.
import React from 'react';
import { Outlet } from 'react-router-dom';
import { useSession } from './SessionContext';
import { Button, ButtonLink, EmptyState, Loading, Page } from '../components/ui';

const EXTRA = {
  precos: { name: 'Preços', about: 'Calcula o preço de venda a partir da ficha técnica, das despesas da empresa e dos impostos de cada canal.' },
  caixa: { name: 'Caixa', about: 'Contas a pagar e a receber, saldo dos bancos e a previsão dos próximos dias.' },
};

const ScopeGate = ({ group = false, extra, children }) => {
  const { companies, company, scope, groupId, loadingScopes, setScope, scopesError, reloadScopes, readOnly, isStaff } = useSession();
  if (loadingScopes) return <Loading label="Abrindo suas empresas…" />;
  if (scopesError) return <Page><EmptyState title="Não consegui abrir suas empresas" description={scopesError} action={<Button variant="primary" onClick={reloadScopes}>Tentar de novo</Button>} /></Page>;
  if (companies.length === 0) {
    return (
      <Page>
        {readOnly ? <EmptyState title="Seu acesso ainda não tem uma empresa" description="Peça a quem criou o seu acesso para ligar a sua empresa a ele." /> : (
          <EmptyState
            title={isStaff ? 'Cadastre o primeiro cliente' : 'Cadastre a primeira empresa'}
            description="Com o CNPJ, os dados são preenchidos sozinhos. Depois é só enviar o balancete ou a DRE."
            action={<><ButtonLink to="/cadastros/empresas?nova=1" variant="primary">Cadastrar empresa</ButtonLink><ButtonLink to="/planilhas">Cadastrar várias por planilha</ButtonLink></>}
          />
        )}
      </Page>
    );
  }
  if (!scope || (groupId && !group)) {
    const options = groupId ? companies.filter((c) => c.group_id === groupId) : companies;
    return (
      <Page>
        <EmptyState
          title={groupId ? 'Escolha uma empresa do grupo' : 'Escolha uma empresa'}
          description={groupId ? 'O grupo soma as empresas na Análise. Aqui os dados são de uma empresa por vez.' : 'O que você vê e lança fica ligado à empresa escolhida.'}
          action={<>{options.slice(0, 12).map((c) => <Button key={c.id} onClick={() => setScope({ type: 'company', id: c.id })}>{c.trade_name || c.name}</Button>)}{options.length > 12 && <ButtonLink to="/clientes" variant="ghost">Ver todas</ButtonLink>}</>}
        />
      </Page>
    );
  }
  if (extra && !company.extras[extra]) {
    const allowed = !company.office_extras || company.office_extras[extra];
    return (
      <Page>
        <EmptyState
          title={`${EXTRA[extra].name} não está ligado em ${company.trade_name || company.name}`}
          description={`${EXTRA[extra].about} ${!allowed ? 'Este extra não faz parte do plano do escritório.' : company.can_manage ? 'É um extra: ligue no cadastro da empresa. O que já estava cadastrado continua guardado.' : 'É um extra. Fale com a sua contabilidade para ligar.'}`}
          action={allowed && company.can_manage && <ButtonLink to={`/cadastros/empresas?editar=${company.id}`} variant="primary">Abrir o cadastro da empresa</ButtonLink>}
        />
      </Page>
    );
  }
  return children ?? <Outlet />;
};

export default ScopeGate;
