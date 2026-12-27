import { createContext, useContext } from 'react';

/**
 * Quem está usando e em qual empresa ou grupo:
 * { user, isAdmin, isStaff, managesTeam, readOnly, admin, companies, groups, scope, company,
 *   companyId, groupId, scopeParams, setScope, reloadScopes, logout, enterAs, leaveAs, updateUser }
 * isStaff: é da equipe de um escritório; managesTeam: administra o escritório;
 * readOnly: só consulta. Cada empresa traz can_write (lança os meses), can_manage
 * (edita o cadastro) e extras: { precos, caixa }.
 */
export const SessionContext = createContext(null);
export const useSession = () => useContext(SessionContext);
