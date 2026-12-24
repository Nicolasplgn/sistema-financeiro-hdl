import axios from 'axios';
import { readSession } from '../app/session';

/** Endereço do backend: mesma máquina que serve a tela, porta 4000. */
export const API_BASE = `http://${window.location.hostname}:4000`;

/**
 * Cliente único da API. Coloca o login em toda requisição e, se o servidor
 * responder 401 (sessão terminada), avisa o App para voltar ao login.
 */
const http = axios.create({ baseURL: `${API_BASE}/api` });

http.interceptors.request.use((config) => {
  const { token } = readSession();
  if (token) config.headers.Authorization = `Bearer ${token}`;
  return config;
});

http.interceptors.response.use(
  (response) => response,
  (error) => {
    const isLogin = String(error?.config?.url || '').startsWith('/auth/login');
    if (error?.response?.status === 401 && !isLogin) window.dispatchEvent(new Event('app:session-expired'));
    return Promise.reject(error);
  },
);

export const errorMessage = (error, fallback = 'Não foi possível concluir a operação.') => {
  if (error?.response) return error.response.data?.error || error.response.data?.message || fallback;
  if (error?.request) return 'O servidor não respondeu. Confira se o backend está ligado.';
  return fallback;
};

export default http;
