// CNPJ com busca na Receita. `onFound` recebe { taxId, name, tradeName, taxRegime, phone }.
import React, { useState } from 'react';
import { Search } from 'lucide-react';
import http, { errorMessage } from '../../services/http';
import { Button, Field, Input } from '../../components/ui';

const CnpjField = ({ value, onChange, onFound, label = 'CNPJ', hint, ...props }) => {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const digits = String(value ?? '').replace(/\D/g, '');
  const search = async () => {
    setBusy(true);
    setError(null);
    try { onFound((await http.get(`/utils/cnpj/${digits}`)).data); } catch (e) { setError(errorMessage(e)); } finally { setBusy(false); }
  };
  return (
    <div className="flex items-start gap-2">
      <Field label={label} hint={hint} error={error} className="flex-1 min-w-0"><Input inputMode="numeric" value={value ?? ''} onChange={(e) => { setError(null); onChange(e.target.value); }} {...props} /></Field>
      <Button icon={Search} className="mt-[27px] !h-11" loading={busy} disabled={digits.length !== 14} onClick={search}>Buscar dados</Button>
    </div>
  );
};

export default CnpjField;
