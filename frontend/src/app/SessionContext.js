import { createContext, useContext } from 'react';

/**
 * Quem está usando e em qual empresa ou grupo:
 * { user, isAdmin, admin, companies, groups, scope, company, companyId, groupId,
 *   scopeParams, setScope, reloadScopes, logout, enterAs, leaveAs, updateUser }
 */
export const SessionContext = createContext(null);
export const useSession = () => useContext(SessionContext);
