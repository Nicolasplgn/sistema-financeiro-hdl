import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { createBrowserRouter, Navigate, Outlet, RouterProvider, useLocation, useRouteError } from 'react-router-dom';
import { Toaster } from 'sonner';

import http, { errorMessage } from './services/http';
import { clearSession, enterAccount, leaveAccount, readScope, readSession, saveScope, saveSession } from './app/session';
import { SessionContext, useSession } from './app/SessionContext';
import { useTheme } from './hooks/useTheme';
import Shell from './app/Shell';
import ScopeGate from './app/ScopeGate';
import { Button, EmptyState, Page } from './components/ui';

import Login from './pages/Login';
import InicioPage from './pages/inicio/InicioPage';
import CaixaLayout from './pages/caixa/CaixaLayout';
import ContasPage from './pages/caixa/ContasPage';
import ExtratoPage from './pages/caixa/ExtratoPage';
import PrevisaoPage from './pages/caixa/PrevisaoPage';
import BancosPage from './pages/caixa/BancosPage';
import MesesPage from './pages/meses/MesesPage';
import ResultadoLayout from './pages/resultado/ResultadoLayout';
import DrePage from './pages/resultado/dre/DrePage';
import AnalisePage from './pages/resultado/AnalisePage';
import SaudePage from './pages/resultado/SaudePage';
import ProjecoesPage from './pages/resultado/ProjecoesPage';
import PrecosLayout from './pages/precos/PrecosLayout';
import PrecosPage from './pages/precos/PrecosPage';
import CustosPage from './pages/precos/CustosPage';
import CanaisPage from './pages/precos/CanaisPage';
import FichasPage from './pages/precos/FichasPage';
import CadastrosLayout from './pages/cadastros/CadastrosLayout';
import EmpresasPage from './pages/cadastros/EmpresasPage';
import ParceirosPage from './pages/cadastros/ParceirosPage';
import CategoriasPage from './pages/cadastros/CategoriasPage';
import HistoricoPage from './pages/cadastros/HistoricoPage';
import UsuariosPage from './pages/cadastros/UsuariosPage';

const AdminOnly = () => (useSession().isAdmin ? <Outlet /> : <Navigate to="/cadastros/empresas" replace />);

/** Os meses mudaram de lugar: endereços guardados de antes continuam abrindo o mês certo. */
const OldMonths = () => { const { pathname, search } = useLocation(); return <Navigate to={`/resultado${pathname}${search}`} replace />; };

const Broken = () => {
  const error = useRouteError();
  const missing = error?.status === 404;
  if (!missing) console.error(error);
  return (
    <Page>
      <EmptyState
        title={missing ? 'Esta página não existe' : 'Esta tela parou de funcionar'}
        description={missing ? 'O endereço pode ter mudado com a nova versão.' : 'Os seus dados estão guardados no servidor. Recarregue para continuar.'}
        action={missing ? <Button variant="primary" onClick={() => window.location.assign('/inicio')}>Ir para o Início</Button> : <Button variant="primary" onClick={() => window.location.reload()}>Recarregar</Button>}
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
          { index: true, element: <Navigate to="/inicio" replace /> },
          // Quem entra pelo endereço do login já está dentro: segue para o Início.
          { path: 'login', element: <Navigate to="/inicio" replace /> },
          { path: 'inicio', element: <ScopeGate group><InicioPage /></ScopeGate> },
          {
            path: 'caixa',
            element: <ScopeGate><CaixaLayout /></ScopeGate>,
            children: [
              { index: true, element: <ContasPage /> },
              { path: 'extrato', element: <ExtratoPage /> },
              { path: 'previsao', element: <PrevisaoPage /> },
              { path: 'bancos', element: <BancosPage /> },
            ],
          },
          { path: 'meses/:mes?', element: <OldMonths /> },
          {
            path: 'resultado',
            element: <ResultadoLayout />,
            children: [
              { index: true, element: <ScopeGate><DrePage /></ScopeGate> },
              { path: 'meses/:mes?', element: <ScopeGate><MesesPage /></ScopeGate> },
              { path: 'analise', element: <ScopeGate group><AnalisePage /></ScopeGate> },
              { path: 'saude', element: <ScopeGate><SaudePage /></ScopeGate> },
              { path: 'projecoes', element: <ScopeGate group><ProjecoesPage /></ScopeGate> },
            ],
          },
          {
            path: 'precos',
            element: <ScopeGate><PrecosLayout /></ScopeGate>,
            children: [
              { index: true, element: <PrecosPage /> },
              { path: ':productId/:channelId', element: <PrecosPage /> },
              { path: 'custos', element: <CustosPage /> },
              { path: 'canais', element: <CanaisPage /> },
              { path: 'fichas/:productId?', element: <FichasPage /> },
            ],
          },
          {
            path: 'cadastros',
            element: <CadastrosLayout />,
            children: [
              { index: true, element: <Navigate to="/cadastros/empresas" replace /> },
              { path: 'empresas', element: <EmpresasPage /> },
              { path: 'parceiros', element: <ScopeGate><ParceirosPage /></ScopeGate> },
              { path: 'categorias', element: <CategoriasPage /> },
              { path: 'historico', element: <HistoricoPage /> },
              { element: <AdminOnly />, children: [{ path: 'usuarios', element: <UsuariosPage /> }] },
            ],
          },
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
      companies, groups,
      loadingScopes: !loaded,
      scopesError: scopes.error,
      scope: current,
      company: companies.find((c) => c.id === companyId) ?? null,
      companyId,
      groupId,
      scopeParams: groupId ? { groupId } : { companyId },
      setScope, reloadScopes, logout,
      enterAs: (data) => { enterAccount(data); refresh(); router.navigate('/inicio'); },
      leaveAs: () => { if (leaveAccount()) { refresh(); router.navigate('/cadastros/usuarios'); } else logout(); },
    };
  }, [scopes, scope, session, userId, setScope, reloadScopes, logout, refresh]);

  return (
    <SessionContext.Provider value={value}>
      {session.user && session.token
        ? <RouterProvider router={router} />
        : <Login onLogin={(data) => { saveSession(data); refresh(); }} />}
      <Toaster theme={theme} position="bottom-center" closeButton toastOptions={{ style: { fontFamily: 'inherit', fontSize: '14px', background: 'var(--surface)', color: 'var(--ink)', border: '1px solid var(--line-strong)', borderRadius: '8px' } }} />
    </SessionContext.Provider>
  );
};

export default App;
