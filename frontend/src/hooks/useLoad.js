import { useCallback, useEffect, useState } from 'react';
import http, { errorMessage } from '../services/http';

/**
 * Busca dados de um endereço e recarrega quando ele (ou os parâmetros) muda.
 *   const { data, error, loading, reload } = useLoad('/overview', { companyId, year });
 * `url` nulo não busca nada. Enquanto recarrega, os dados anteriores do MESMO
 * endereço continuam na tela; ao trocar de endereço, somem.
 */
export function useLoad(url, params) {
  const key = url ? JSON.stringify([url, params ?? {}]) : null;
  const [state, setState] = useState({ key: null, data: null, error: null });
  const [version, setVersion] = useState(0);

  useEffect(() => {
    if (!key) return undefined;
    let alive = true;
    const [path, query] = JSON.parse(key);
    http.get(path, { params: query })
      .then((r) => { if (alive) setState({ key, data: r.data, error: null }); })
      .catch((e) => { if (alive) setState((s) => ({ key, data: s.key === key ? s.data : null, error: errorMessage(e, 'Não foi possível carregar os dados.') })); });
    return () => { alive = false; };
  }, [key, version]);

  const reload = useCallback(() => setVersion((v) => v + 1), []);
  const current = state.key === key;
  return { data: current ? state.data : null, error: current ? state.error : null, loading: Boolean(key) && !current, reload };
}
