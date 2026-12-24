// Sessão guardada no navegador: login, empresa em uso e o acesso original do
// administrador enquanto ele está na conta de outra pessoa.
const KEYS = { token: 'rc_token', user: 'rc_user', scope: 'rc_entity', admin: 'rc_admin_session' };

const parse = (key) => {
  try { return JSON.parse(localStorage.getItem(key)); } catch { return null; }
};

export const readSession = () => ({ token: localStorage.getItem(KEYS.token), user: parse(KEYS.user), admin: parse(KEYS.admin) });

export const saveSession = ({ token, user }) => {
  localStorage.setItem(KEYS.token, token);
  localStorage.setItem(KEYS.user, JSON.stringify(user));
};

export const saveToken = (token) => localStorage.setItem(KEYS.token, token);

export const clearSession = () => Object.values(KEYS).forEach((k) => localStorage.removeItem(k));

/** Entra na conta de outra pessoa guardando o acesso do administrador. */
export const enterAccount = ({ token, user }) => {
  const { token: adminToken, user: adminUser } = readSession();
  localStorage.setItem(KEYS.admin, JSON.stringify({ token: adminToken, user: adminUser }));
  localStorage.removeItem(KEYS.scope);
  saveSession({ token, user });
};

/** Volta ao acesso do administrador; devolve o usuário dele. */
export const leaveAccount = () => {
  const { admin } = readSession();
  localStorage.removeItem(KEYS.admin);
  localStorage.removeItem(KEYS.scope);
  if (admin) saveSession(admin);
  return admin?.user ?? null;
};

export const readScope = () => {
  const s = parse(KEYS.scope);
  return s?.id && (s.type === 'company' || s.type === 'group') ? { type: s.type, id: s.id } : null;
};
export const saveScope = (scope) => {
  if (scope) localStorage.setItem(KEYS.scope, JSON.stringify(scope));
  else localStorage.removeItem(KEYS.scope);
};
