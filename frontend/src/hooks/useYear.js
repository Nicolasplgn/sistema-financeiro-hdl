import { useCallback } from 'react';
import { useSearchParams } from 'react-router-dom';

const KEY = 'rc_year';

/** Ano escolhido: fica no endereço (?ano=2026) e é lembrado entre as telas. */
export const useYear = () => {
  const [params, setParams] = useSearchParams();
  const year = Number(params.get('ano')) || Number(sessionStorage.getItem(KEY)) || new Date().getFullYear();
  const setYear = useCallback((next) => {
    sessionStorage.setItem(KEY, String(next));
    setParams((p) => { p.set('ano', String(next)); p.delete('p'); return p; }, { replace: true });
  }, [setParams]);
  return [year, setYear];
};
