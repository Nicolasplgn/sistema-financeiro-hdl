import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { createBrowserRouter, Navigate, Outlet, RouterProvider, useLocation, useRouteError } from 'react-router-dom';
import { Toaster } from 'sonner';

import http, { errorMessage } from './services/http';
import { clearSession, enterAccount, leaveAccount, readScope, readSession, saveScope, saveSession } from './app/session';
import { SessionContext, useSession } from './app/SessionContext';
import { useTheme } from './hooks/useTheme';
import Shell from './app/Shell';
import ScopeGate from './app/ScopeGate';
import { Button, EmptyState, Loading, Page } from './components/ui';

import Login from './pages/Login';
import LinkPage from './pages/LinkPage';
import ClientesPage from './pages/clientes/ClientesPage';
import EquipePage from './pages/equipe/EquipePage';
import EscritoriosPage from './pages/equipe/EscritoriosPage';
import DreLayout from './pages/dre/DreLayout';
import DrePage from './pages/dre/DrePage';
import MesesPage from './pages/meses/MesesPage';
import AnaliseLayout from './pages/analise/AnaliseLayout';
import ResumoPage from './pages/analise/ResumoPage';
import AnalisePage from './pages/analise/AnalisePage';
import SaudePage from './pages/analise/SaudePage';
import ProjecoesPage from './pages/analise/ProjecoesPage';
import PlanilhasPage from './pages/planilhas/PlanilhasPage';
import CaixaLayout from './pages/caixa/CaixaLayout';
import ContasPage from './pages/caixa/ContasPage';
import ExtratoPage from './pages/caixa/ExtratoPage';
import PrevisaoPage from './pages/caixa/PrevisaoPage';
import BancosPage from './pages/caixa/BancosPage';
import PrecosLayout from './pages/precos/PrecosLayout';
import PrecosPage from './pages/precos/PrecosPage';
import CustosPage from './pages/precos/CustosPage';
import CanaisPage from './pages/precos/CanaisPage';
import FichasPage from './pages/precos/FichasPage';
import PrecoDrePage from './pages/precos/PrecoDrePage';
import CadastrosLayout from './pages/cadastros/CadastrosLayout';
import EmpresasPage from './pages/cadastros/EmpresasPage';
import ParceirosPage from './pages/cadastros/ParceirosPage';
import CategoriasPage from './pages/cadastros/CategoriasPage';
import HistoricoPage from './pages/cadastros/HistoricoPage';
import UsuariosPage from './pages/cadastros/UsuariosPage';

/** O escritório abre nos clientes; a empresa, na DRE. */
const Home = () => {
  const { isStaff, seesClients, scope, groupId, loadingScopes } = useSession();
  if (loadingScopes) return <Loading label="Abrindo…" />;
  return <Navigate to={isStaff || (seesClients && !scope) ? '/clientes' : groupId ? '/analise' : '/dre'} replace />;
};
const Only = ({ when }) => {
  const session = useSession();
  if (session.loadingScopes) return <Loading />;
  return session[when] ? <Outlet /> : <Navigate to="/" replace />;
};

/** Endereços de versões antigas continuam abrindo a tela certa. */
const MOVED = [['/resultado/meses', '/dre/meses'], ['/resultado/analise', '/analise/periodo'], ['/resultado/saude', '/analise/saude'], ['/resultado/projecoes', '/analise/projecoes'], ['/resultado', '/dre'], ['/meses', '/dre/meses'], ['/inicio', '/analise']];
const Moved = () => {
  const { pathname, search } = useLocation();
  const [from, to] = MOVED.find(([old]) => pathname.startsWith(old));
  return <Navigate to={`${to}${pathname.slice(from.length)}${search}`} replace />;
};

const Broken = () => {
  const error = useRouteError();
  const missing = error?.status === 404;
  if (!missing) console.error(error);
  return (
    <Page>
      <EmptyState
        title={missing ? 'Esta página não existe' : 'Esta tela parou de funcionar'}
        description={missing ? 'O endereço pode ter mudado com a nova versão.' : 'Os seus dados estão guardados no servidor. Recarregue para continuar.'}
        action={missing ? <Button variant="primary" onClick={() => window.location.assign('/')}>Ir para a tela inicial</Button> : <Button variant="primary" onClick={() => window.location.reload()}>Recarregar</Button>}
      />
    </Page>
  );
};

const router = createBrowserRouter([
  {
    element: <Shell />,
    errorElement: <Broken />,
    children: [
      {
        errorElement: <Broken />,
        children: [
          { index: true, element: <Home /> },
          // Quem entra pelo endereço do login já está dentro: segue para a tela inicial.
          { path: 'login', element: <Home /> },
          { path: 'entrar', element: <Home /> },
          { element: <Only when="seesClients" />, children: [{ path: 'clientes', element: <ClientesPage /> }] },
          { element: <Only when="managesTeam" />, children: [{ path: 'equipe', element: <EquipePage /> }] },
          { element: <Only when="isAdmin" />, children: [{ path: 'escritorios', element: <EscritoriosPage /> }] },
          {
            path: 'dre',
            element: <DreLayout />,
            children: [
              { index: true, element: <ScopeGate><DrePage /></ScopeGate> },
              { path: 'meses/:mes?', element: <ScopeGate><MesesPage /></ScopeGate> },
            ],
          },
          {
            path: 'analise',
            element: <AnaliseLayout />,
            children: [
              { index: true, element: <ScopeGate group><ResumoPage /></ScopeGate> },
              { path: 'periodo', element: <ScopeGate group><AnalisePage /></ScopeGate> },
              { path: 'saude', element: <ScopeGate><SaudePage /></ScopeGate> },
              { path: 'projecoes', element: <ScopeGate group><ProjecoesPage /></ScopeGate> },
            ],
          },
          { element: <Only when="canEdit" />, children: [{ path: 'planilhas', element: <PlanilhasPage /> }] },
          {
            path: 'caixa',
            element: <ScopeGate extra="caixa"><CaixaLayout /></ScopeGate>,
            children: [
              { index: true, element: <ContasPage /> },
              { path: 'extrato', element: <ExtratoPage /> },
              { path: 'previsao', element: <PrevisaoPage /> },
              { path: 'bancos', element: <BancosPage /> },
            ],
          },
          {
            path: 'precos',
            element: <ScopeGate extra="precos"><PrecosLayout /></ScopeGate>,
            children: [
              { index: true, element: <PrecosPage /> },
              { path: ':productId/:channelId', element: <PrecosPage /> },
              { path: 'custos', element: <CustosPage /> },
              { path: 'canais', element: <CanaisPage /> },
              { path: 'fichas/:productId?', element: <FichasPage /> },
              { path: 'dre', element: <PrecoDrePage /> },
            ],
          },
          {
            path: 'cadastros',
            element: <Only when="canEdit" />,
            children: [{ element: <CadastrosLayout />, children: [
              { index: true, element: <Navigate to="/cadastros/empresas" replace /> },
              { path: 'empresas', element: <EmpresasPage /> },
              { path: 'parceiros', element: <ScopeGate><ParceirosPage /></ScopeGate> },
              { path: 'categorias', element: <CategoriasPage /> },
              { path: 'historico', element: <HistoricoPage /> },
              { element: <Only when="isAdmin" />, children: [{ path: 'usuarios', element: <UsuariosPage /> }] },
            ] }],
          },
          ...['inicio', 'meses/:mes?', 'resultado/*'].map((path) => ({ path, element: <Moved /> })),
          { path: '*', loader: () => { throw new Response('', { status: 404 }); }, element: null },
        ],
      },
    ],
  },
]);

const App = () => {
  const { theme } = useTheme();
  const [session, setSession] = useState(readSession);
  const [scope, setScopeState] = useState(readScope);
  const [scopes, setScopes] = useState({ user: null, companies: [], groups: [], error: null });
  const [version, setVersion] = useState(0);
  // Link de convite ou de senha nova: o código fica depois do #, que o navegador não envia a servidor nenhum.
  const [link, setLink] = useState(() => (window.location.pathname === '/entrar' && window.location.hash.length > 1 ? window.location.hash.slice(1) : null));
  const userId = session.user?.id ?? null;

  const setScope = useCallback((next) => { saveScope(next); setScopeState(next); }, []);
  const refresh = useCallback(() => { setSession(readSession()); setScopeState(readScope()); }, []);
  const reloadScopes = useCallback(() => setVersion((v) => v + 1), []);

  const logout = useCallback(() => {
    clearSession();
    setSession({ token: null, user: null, admin: null });
    setScopeState(null);
    setScopes({ user: null, companies: [], groups: [], error: null });
  }, []);

  useEffect(() => {
    window.addEventListener('app:session-expired', logout);
    return () => window.removeEventListener('app:session-expired', logout);
  }, [logout]);

  // Dados do usuário e lista de empresas; refaz quando alguém cadastra ou edita uma empresa.
  useEffect(() => {
    if (!userId) return undefined;
    let alive = true;
    Promise.all([http.get('/companies'), http.get('/groups')])
      .then(([c, g]) => { if (alive) setScopes({ user: userId, companies: c.data, groups: g.data, error: null }); })
      .catch((e) => { if (alive) setScopes((s) => ({ ...s, user: userId, error: errorMessage(e) })); });
    return () => { alive = false; };
  }, [userId, version]);

  const value = useMemo(() => {
    const { companies, groups } = scopes;
    const loaded = scopes.user === userId;
    const exists = scope && (scope.type === 'group' ? companies.some((c) => c.group_id === scope.id) : companies.some((c) => c.id === scope.id));
    // Sem escolha válida e com uma empresa só: já entra nela.
    const current = exists ? scope : companies.length === 1 ? { type: 'company', id: companies[0].id } : null;
    const companyId = current?.type === 'company' ? current.id : null;
    const groupId = current?.type === 'group' ? current.id : null;
    return {
      user: session.user,
      admin: session.admin,
      isAdmin: session.user?.role === 'SUPER_ADMIN',
      /** Equipe de um escritório de contabilidade: vê todos os clientes dele. */
      isStaff: Boolean(session.user?.office_id),
      managesTeam: Boolean(session.user?.office_id) && session.user?.role === 'ADMIN',
      seesClients: Boolean(session.user?.office_id) || session.user?.role === 'SUPER_ADMIN' || companies.length > 1,
      /** Quem só consulta não cadastra nem lança. */
      readOnly: session.user?.role === 'CLIENT',
      canEdit: session.user?.role !== 'CLIENT',
      companies, groups,
      loadingScopes: !loaded,
      scopesError: scopes.error,
      scope: current,
      company: companies.find((c) => c.id === companyId) ?? null,
      companyId,
      groupId,
      scopeParams: groupId ? { groupId } : { companyId },
      setScope, reloadScopes, logout,
      enterAs: (data) => { enterAccount(data); refresh(); router.navigate('/'); },
      leaveAs: () => { if (leaveAccount()) { refresh(); router.navigate('/cadastros/usuarios'); } else logout(); },
    };
  }, [scopes, scope, session, userId, setScope, reloadScopes, logout, refresh]);

  return (
    <SessionContext.Provider value={value}>
      {link
        ? <LinkPage token={link} onDone={(data) => { clearSession(); if (data) saveSession(data); window.history.replaceState(null, '', '/'); refresh(); setLink(null); router.navigate('/'); }} />
        : session.user && session.token ? <RouterProvider router={router} />
        : <Login onLogin={(data) => { saveSession(data); refresh(); }} />}
      <Toaster mobileOffset={{ bottom: 76 }} theme={theme} position="bottom-center" closeButton toastOptions={{ style: { fontFamily: 'inherit', fontSize: '14px', background: 'var(--surface)', color: 'var(--ink)', border: '1px solid var(--line-strong)', borderRadius: '8px' } }} />
    </SessionContext.Provider>
  );
};

export default App;
