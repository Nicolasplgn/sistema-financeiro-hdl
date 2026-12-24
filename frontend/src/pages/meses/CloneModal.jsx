import React, { useState } from 'react';
import { toast } from 'sonner';
import http, { errorMessage } from '../../services/http';
import { Alert, Button, Field, Input, Modal } from '../../components/ui';
import { monthName, shiftMonth } from '../../utils/format';

const CloneModal = ({ open, month, companyId, onClose, onDone }) => {
  const [target, setTarget] = useState(shiftMonth(month, 1));
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);
  const submit = async (e) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await http.post('/entries/clone', { companyId, sourceMonth: month, targetMonth: target });
      toast.success(`Valores copiados para ${monthName(target)}. Ajuste o que mudou.`);
      onDone(target);
    } catch (err) { setError(errorMessage(err)); setBusy(false); }
  };
  return (
    <Modal
      open={open} onClose={onClose} size="sm" title={`Copiar ${monthName(month)}`} description="Leva os valores e o detalhamento. Bom quando os meses se parecem."
      footer={<><Button onClick={onClose}>Cancelar</Button><Button variant="primary" type="submit" form="copiar-mes" loading={busy} disabled={!target || target === month}>Copiar</Button></>}
    >
      <form id="copiar-mes" onSubmit={submit} className="space-y-4">
        <Field label="Para o mês" error={target === month ? 'Escolha um mês diferente.' : undefined}><Input type="month" value={target} onChange={(e) => setTarget(e.target.value)} /></Field>
        {error && <Alert tone="error">{error}</Alert>}
      </form>
    </Modal>
  );
};

export default CloneModal;
