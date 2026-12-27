// Moldura do sistema: o menu de cada tipo de acesso, a empresa em uso e a conta da pessoa.
import React, { useEffect, useRef, useState } from 'react';
import { NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import {
  Building2, ChartColumn, Check, ChevronsLeft, ChevronsRight, ChevronsUpDown, Ellipsis, FileSpreadsheet, FileText, FolderCog, KeyRound, Landmark, Layers, LogOut, Moon, Sun, Tag, UsersRound, Wallet,
} from 'lucide-react';
import { useSession } from './SessionContext';
import ChangePassword from './ChangePassword';
import Menu, { MenuItem } from '../components/ui/Menu';
import { Button } from '../components/ui';
import { ReadOnly } from '../components/ui/readOnly';
import { useTheme } from '../hooks/useTheme';
import Brand from '../components/Brand';
import { cx } from '../utils/cx';
import { REGIME_LABEL } from '../utils/format';

/**
 * Quem vê o quê. O escritório começa pelos clientes; a empresa, pela DRE. Preços e
 * Caixa são extras: só aparecem onde estão ligados. Cadastros fica à parte, embaixo.
 */
const navFor = ({ isAdmin, seesClients, managesTeam, readOnly, company, companies }) => {
  const extra = (id) => (company ? company.extras[id] : companies.some((c) => c.extras[id]));
  return [
    seesClients && { to: '/clientes', label: 'Clientes', icon: Building2 },
    { to: '/dre', label: 'DRE', icon: FileText },
    { to: '/analise', label: 'Análise', icon: ChartColumn },
    !readOnly && { to: '/planilhas', label: 'Planilhas', icon: FileSpreadsheet },
    extra('precos') && { to: '/precos', label: 'Preços', icon: Tag },
    extra('caixa') && { to: '/caixa', label: 'Caixa', icon: Wallet },
    managesTeam && { to: '/equipe', label: 'Equipe', icon: UsersRound },
    isAdmin && { to: '/escritorios', label: 'Escritórios', icon: Landmark },
  ].filter(Boolean);
};
const RECORDS = { to: '/cadastros', label: 'Cadastros', icon: FolderCog };

const scopeName = ({ scope, company, groups }) => {
  if (company) return company.trade_name || company.name;
  if (scope?.type === 'group') return groups.find((g) => g.id === scope.id)?.name ?? 'Grupo';
  return 'Escolher empresa';
};

const LINK = 'flex items-center gap-2.5 min-h-10 px-3 rounded-[6px] text-sm hover:bg-surface-3';

/** Empresa ou grupo em uso: vale para todas as telas. */
const ScopePicker = ({ collapsed = false, light = false }) => {
  const session = useSession();
  const { companies, groups, scope, company, setScope, readOnly, seesClients } = session;
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const [query, setQuery] = useState('');
  const name = scopeName(session);
  const match = (c) => `${c.trade_name || ''} ${c.name} ${c.tax_id || ''}`.toLowerCase().includes(query.trim().toLowerCase());
  const groupsWithCompanies = groups.filter((g) => companies.some((c) => c.group_id === g.id));

  return (
    <Menu
      className="w-[290px]"
      trigger={({ toggle, props }) => (
        <button
          type="button"
          onClick={toggle}
          title={name}
          className={cx(
            'w-full flex items-center gap-2 rounded-[6px] text-left transition-colors',
            light ? 'h-10 px-2 text-ink hover:bg-surface-3' : 'min-h-[52px] px-2.5 py-2 bg-sidebar-active/0 border border-sidebar-active hover:bg-sidebar-active text-white',
            collapsed && 'justify-center !px-0',
          )}
          {...props}
        >
          {collapsed ? (scope?.type === 'group' ? <Layers size={18} /> : <Building2 size={18} />) : (
            <>
              <span className="min-w-0 flex-1">
                <span className="block font-semibold truncate leading-tight">{name}</span>
                {!light && <span className="block text-xs text-sidebar-ink-2 truncate">{company ? REGIME_LABEL[company.tax_regime] : scope?.type === 'group' ? 'Grupo, soma das empresas' : 'Nenhuma em uso'}</span>}
              </span>
              <ChevronsUpDown size={15} className={light ? 'text-ink-3' : 'text-sidebar-ink-2'} />
            </>
          )}
        </button>
      )}
    >
      {(close) => {
        const choose = (next) => {
          setScope(next);
          setQuery('');
          close();
          // Nas telas do escritório a empresa em uso não muda nada: escolher uma é querer abrir ela.
          if (/^\/(clientes|equipe|escritorios)/.test(pathname)) navigate(next.type === 'group' ? '/analise' : '/dre');
        };
        return (
          <div className="max-h-[60vh] overflow-y-auto scroll-thin">
            {companies.length > 7 && (
              <input autoFocus value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Procurar empresa" aria-label="Procurar empresa" className="w-full h-10 px-3 mb-1 rounded-[6px] border border-line-strong bg-surface outline-none focus:border-ink" />
            )}
            {companies.filter(match).map((c) => {
              const active = scope?.type === 'company' && scope.id === c.id;
              return (
                <MenuItem key={c.id} active={active} onClick={() => choose({ type: 'company', id: c.id })}>
                  <span className="flex items-center justify-between gap-2"><span className="truncate">{c.trade_name || c.name}</span>{active && <Check size={15} />}</span>
                </MenuItem>
              );
            })}
            {companies.length === 0 && <p className="px-3 py-2 text-sm text-ink-2">Nenhuma empresa cadastrada.</p>}
            {groupsWithCompanies.length > 0 && !query && (
              <div className="mt-1 pt-1 border-t border-line">
                <p className="px-3 pt-2 pb-1 text-xs text-ink-2">Somar as empresas de um grupo</p>
                {groupsWithCompanies.map((g) => (
                  <MenuItem key={g.id} icon={Layers} active={scope?.type === 'group' && scope.id === g.id} onClick={() => choose({ type: 'group', id: g.id })}>{g.name}</MenuItem>
                ))}
              </div>
            )}
            {!readOnly && (
              <div className="mt-1 pt-1 border-t border-line">
                {seesClients && <NavLink to="/clientes" onClick={close} className={LINK}><UsersRound size={16} className="text-ink-2" /> Ver todos os clientes</NavLink>}
                <NavLink to="/cadastros/empresas" onClick={close} className={LINK}><Building2 size={16} className="text-ink-2" /> Cadastrar ou editar empresas</NavLink>
              </div>
            )}
          </div>
        );
      }}
    </Menu>
  );
};

const AccountMenu = ({ collapsed = false, compact = false }) => {
  const { user, admin, logout } = useSession();
  const { isDark, toggleTheme } = useTheme();
  const [passwordOpen, setPasswordOpen] = useState(false);
  return (
    <>
      <Menu
        side={compact ? 'bottom' : 'top'}
        align={compact ? 'right' : 'left'}
        trigger={({ toggle, props }) => (
          <button type="button" onClick={toggle} aria-label="Minha conta" className={cx('flex items-center gap-2.5 rounded-[6px] text-left', compact ? 'p-1' : 'w-full p-2 text-sidebar-ink hover:bg-sidebar-active hover:text-white', collapsed && 'justify-center')} {...props}>
            <span className={cx('w-8 h-8 rounded-full font-semibold flex items-center justify-center shrink-0', compact ? 'bg-brand text-brand-ink' : 'bg-sidebar-active text-white')}>{(user.full_name || user.email || '?').charAt(0).toUpperCase()}</span>
            {!collapsed && !compact && <span className="min-w-0 truncate text-sm font-semibold">{user.full_name}</span>}
          </button>
        )}
      >
        {(close) => (
          <>
            <div className="px-3 pt-2 pb-2.5 mb-1 border-b border-line">
              <p className="font-semibold truncate">{user.full_name}</p>
              <p className="text-sm text-ink-2 truncate">{user.email}</p>
            </div>
            <MenuItem icon={isDark ? Sun : Moon} onClick={toggleTheme}>{isDark ? 'Usar tema claro' : 'Usar tema escuro'}</MenuItem>
            {!admin && <MenuItem icon={KeyRound} onClick={() => { close(); setPasswordOpen(true); }}>Trocar minha senha</MenuItem>}
            <MenuItem icon={LogOut} onClick={logout}>Sair</MenuItem>
          </>
        )}
      </Menu>
      <ChangePassword open={passwordOpen} onClose={() => setPasswordOpen(false)} />
    </>
  );
};

const NavItem = ({ item, collapsed }) => (
  <li>
    <NavLink
      to={item.to}
      title={collapsed ? item.label : undefined}
      className={({ isActive }) => cx(
        'flex items-center gap-3 h-11 px-3 rounded-[6px] transition-colors',
        collapsed && 'justify-center !px-0',
        isActive ? 'bg-sidebar-active text-white font-semibold' : 'hover:bg-sidebar-active hover:text-white',
      )}
    >
      <item.icon size={19} className="shrink-0" strokeWidth={1.8} />
      {!collapsed && item.label}
    </NavLink>
  </li>
);

/** Menu do celular: cabem quatro; o resto fica em "Mais". */
const MobileNav = ({ items }) => {
  const { pathname } = useLocation();
  const [main, rest] = [items.slice(0, 4), items.slice(4)];
  const inRest = rest.some((i) => pathname.startsWith(i.to));
  const tab = (active) => cx('w-full flex flex-col items-center justify-center gap-0.5 h-[58px] text-xs', active ? 'bg-sidebar-active text-white font-semibold' : '');
  return (
    <nav aria-label="Menu principal" className="print:hidden lg:hidden shrink-0 grid bg-sidebar text-sidebar-ink pb-[env(safe-area-inset-bottom)]" style={{ gridTemplateColumns: `repeat(${main.length + (rest.length > 0 ? 1 : 0)}, minmax(0, 1fr))` }}>
      {main.map((item) => <NavLink key={item.to} to={item.to} className={({ isActive }) => tab(isActive)}><item.icon size={20} strokeWidth={1.8} /> {item.label}</NavLink>)}
      {rest.length > 0 && (
        <Menu side="top" align="right" className="text-ink" trigger={({ toggle, props }) => <button type="button" onClick={toggle} className={tab(inRest)} {...props}><Ellipsis size={20} strokeWidth={1.8} /> Mais</button>}>
          {(close) => rest.map((item) => <NavLink key={item.to} to={item.to} onClick={close} className={({ isActive }) => cx(LINK, isActive && 'font-semibold bg-surface-3')}><item.icon size={16} className="text-ink-2" /> {item.label}</NavLink>)}
        </Menu>
      )}
    </nav>
  );
};

const Shell = () => {
  const session = useSession();
  const { user, admin, leaveAs } = session;
  const nav = navFor(session);
  const [collapsed, setCollapsed] = useState(() => localStorage.getItem('rc_sidebar_collapsed') === 'true');
  const { pathname } = useLocation();
  const main = useRef(null);

  useEffect(() => { localStorage.setItem('rc_sidebar_collapsed', String(collapsed)); }, [collapsed]);
  // Trocou de tela: volta ao topo. Trocas dentro da mesma tela (mês, preço) ficam onde estão.
  const area = pathname.split('/').slice(1, 3).join('/').replace(/^(precos)\/.*$/, '$1');
  useEffect(() => { main.current?.scrollTo(0, 0); }, [area]);

  return (
    <div className="flex h-dvh overflow-hidden print:block print:h-auto print:overflow-visible">
      <aside className={cx('print:hidden hidden lg:flex flex-col shrink-0 bg-sidebar text-sidebar-ink transition-[width] duration-200', collapsed ? 'w-[68px]' : 'w-[232px]')}>
        <div className={cx('pt-6 pb-5', collapsed ? 'px-0 text-center' : 'px-5')}>
          <Brand compact={collapsed} />
        </div>
        <div className="px-3 pb-4"><ScopePicker collapsed={collapsed} /></div>
        <nav aria-label="Menu principal" className="flex-1 px-3 overflow-y-auto scroll-none">
          <ul className="space-y-1">{nav.map((item) => <NavItem key={item.to} item={item} collapsed={collapsed} />)}</ul>
          {!session.readOnly && <ul className="mt-3 pt-3 border-t border-sidebar-line"><NavItem item={RECORDS} collapsed={collapsed} /></ul>}
        </nav>
        <div className="p-3 border-t border-sidebar-line space-y-1">
          <AccountMenu collapsed={collapsed} />
          <button type="button" onClick={() => setCollapsed((c) => !c)} className={cx('w-full flex items-center gap-2.5 h-9 px-3.5 rounded-[6px] text-sm text-sidebar-ink-2 hover:text-white hover:bg-sidebar-active', collapsed && 'justify-center !px-0')} aria-label={collapsed ? 'Abrir menu' : 'Recolher menu'}>
            {collapsed ? <ChevronsRight size={17} /> : <><ChevronsLeft size={17} /> Recolher menu</>}
          </button>
        </div>
      </aside>

      <div className="flex-1 flex flex-col min-w-0 print:block">
        {/* Celular e tablet: empresa em cima, menu embaixo */}
        <header className="print:hidden lg:hidden h-14 shrink-0 flex items-center justify-between gap-2 px-3 bg-surface border-b border-line">
          <div className="min-w-0 max-w-[70vw]"><ScopePicker light /></div>
          <AccountMenu compact />
        </header>

        {admin && (
          <div className="print:hidden shrink-0 flex flex-wrap items-center justify-between gap-2 px-4 sm:px-8 py-2 bg-warn-soft text-ink text-sm">
            <span>Você está na conta de <strong>{user.full_name}</strong>. O que fizer aqui vale para essa pessoa.</span>
            <Button size="sm" onClick={leaveAs}>Voltar para a minha conta</Button>
          </div>
        )}

        <main ref={main} className="flex-1 overflow-y-auto scroll-thin scroll-pb-24 print:overflow-visible"><ReadOnly.Provider value={session.readOnly}><Outlet /></ReadOnly.Provider></main>

        <MobileNav items={session.readOnly ? nav : [...nav, RECORDS]} />
      </div>
    </div>
  );
};

export default Shell;
