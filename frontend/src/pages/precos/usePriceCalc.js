import { useEffect, useRef, useState } from 'react';
import http, { errorMessage } from '../../services/http';

/**
 * Preço completo (markup e tributos) de um modelo em um canal. Com `overrides`
 * o servidor calcula com esses valores sem gravar nada. Refaz a conta quando o
 * cadastro muda (`version`). Durante a troca, `result` guarda a conta anterior
 * do MESMO preço para o número não piscar.
 */
export const usePriceCalc = ({ productId, channelId, overrides, version }) => {
  const [state, setState] = useState({ key: null, result: null, error: null });
  const request = useRef(0);
  const key = `${productId}:${channelId}`;

  useEffect(() => {
    if (!productId || !channelId) return undefined;
    const id = ++request.current;
    const timer = setTimeout(() => {
      const call = overrides
        ? http.post('/pricing/simulate', { productId, channelId, overrides })
        : http.get('/price-calc', { params: { productId, channelId } });
      call
        .then((r) => { if (id === request.current) setState({ key, result: r.data, error: null }); })
        .catch((e) => { if (id === request.current) setState((s) => ({ key, result: s.key === key ? s.result : null, error: errorMessage(e, 'Não foi possível calcular o preço.') })); });
    }, overrides ? 60 : 0);
    return () => clearTimeout(timer);
  }, [productId, channelId, overrides, version, key]);

  const current = state.key === key;
  return { result: current ? state.result : null, error: current ? state.error : null };
};
