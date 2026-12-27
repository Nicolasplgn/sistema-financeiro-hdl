import axios from 'axios';
import { readSession } from '../app/session';

/**
 * Endereço do servidor. Em desenvolvimento, é a mesma máquina que serve a tela, na porta 4000,
 * seja pelo localhost ou pela rede. A tela gerada para hospedar usa o próprio endereço;
 * se o servidor ficar em outro, VITE_SERVER_URL diz qual na hora de gerar.
 * (VITE_API_URL, de versões antigas, não vale mais: guardava o IP de uma rede que muda.)
 */
export const API_BASE = import.meta.env.VITE_SERVER_URL ?? (import.meta.env.DEV ? `http://${window.location.hostname}:${import.meta.env.VITE_API_PORT ?? 4000}` : '');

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
    const path = String(error?.config?.url || '');
    if (error?.response?.status === 401 && !path.startsWith('/auth/login') && !path.startsWith('/auth/link')) window.dispatchEvent(new Event('app:session-expired'));
    return Promise.reject(error);
  },
);

export const errorMessage = (error, fallback = 'Não foi possível concluir a operação.') => {
  if (error?.response) return error.response.data?.error || error.response.data?.message || fallback;
  if (error?.request) return 'O servidor não respondeu. Confira se ele está ligado.';
  return fallback;
};

export const errorCode = (error) => error?.response?.data?.code ?? null;

/** Corpo com arquivo, para os envios de planilha e balancete. */
export const fileForm = (file, fields = {}) => {
  const body = new FormData();
  Object.entries(fields).forEach(([name, value]) => { if (value !== null && value !== undefined) body.append(name, value); });
  body.append('file', file);
  return body;
};

export default http;
