// Um arquivo aberto para conferir. Cada escolha vai na hora para o servidor, que a
// repete nos outros arquivos da empresa; gravar usa exatamente o que está na tela.
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import http, { errorCode, errorMessage } from '../../services/http';
import { useLoad } from '../../hooks/useLoad';
import { Alert, Button, Field, Input, Loading, Modal, Select } from '../ui';
import { createQueue } from '../../utils/queue';
import { monthName } from '../../utils/format';
import AccountsReview from './AccountsReview';
import { linesById, summarize } from './accounts';

const ReviewModal = ({ id, companies, position, onClose, onSaved, onRemoved }) => {
  const [item, setItem] = useState(null);
  const [error, setError] = useState(null);
  const [choices, setChoices] = useState({}); // o que ainda está indo para o servidor
  const [saving, setSaving] = useState(false);
  const version = useRef(null);
  const [enqueue] = useState(createQueue);
  const { data: lines } = useLoad('/dre-lines');
  const byId = useMemo(() => linesById(lines ?? []), [lines]);
  const summary = useMemo(() => (item ? summarize(item.contas, choices, byId) : null), [item, choices, byId]);

  const show = (data) => { version.current = data.versao; setItem(data); setError(null); };
  useEffect(() => {
    let alive = true;
    http.get(`/imports/${id}`).then((r) => { if (alive) show(r.data); }).catch((e) => { if (alive) setError(errorMessage(e)); });
    return () => { alive = false; };
  }, [id]);

  const reopen = async () => { try { show((await http.get(`/imports/${id}`)).data); setChoices({}); } catch (e) { setError(errorMessage(e)); } };
  const change = (body) => enqueue(async () => {
    try { show((await http.put(`/imports/${id}`, { versao: version.current, ...body })).data); } catch (e) {
      toast.error(errorMessage(e));
      await reopen();
    }
  });
  const choose = async (conta, line) => {
    setChoices((old) => ({ ...old, [conta.id]: line }));
    await change({ escolhas: { [conta.id]: line } });
    setChoices((old) => { if (old[conta.id] !== line) return old; const next = { ...old }; delete next[conta.id]; return next; });
  };
  const save = async () => {
    setSaving(true);
    try {
      await enqueue(async () => {
        const r = await http.post(`/imports/${id}/gravar`, { versao: version.current, confirm: item.ocupado });
        onSaved(r.data);
      });
    } catch (e) {
      toast.error(errorMessage(e, 'Não consegui gravar o mês.'));
      if (['VERSAO_ANTIGA', 'MES_PREENCHIDO'].includes(errorCode(e))) await reopen();
      setSaving(false);
    }
  };
  const remove = async () => { try { await http.delete(`/imports/${id}`); onRemoved(); } catch (e) { toast.error(errorMessage(e)); } };

  const ready = item && lines;
  const month = item?.mes ? monthName(item.mes) : '';
  const blocked = !ready || !item.empresa_certa || !item.mes_certo || summary.pendentes > 0;
  const why = !ready ? '' : !item.empresa_certa ? 'Falta dizer de que empresa é.' : !item.mes_certo ? 'Falta confirmar o mês.' : summary.pendentes > 0 ? `Falta escolher onde ${summary.pendentes === 1 ? 'entra 1 conta' : `entram ${summary.pendentes} contas`}.` : '';

  return (
    <Modal
      open size="xl" onClose={onClose}
      title={item ? `${item.empresa?.nome ?? 'Empresa a definir'}${month ? `, ${month}` : ''}` : 'Abrindo o arquivo…'}
      description={item ? `${item.arquivo}. Nada foi gravado ainda.${position ? ` ${position}` : ''}` : undefined}
      footer={ready && (
        <>
          <Button variant="danger-ghost" icon={Trash2} onClick={remove} className="mr-auto">Tirar da lista</Button>
          {why && <p className="self-center text-sm text-warn">{why}</p>}
          <Button onClick={onClose}>Deixar para depois</Button>
          <Button variant="primary" loading={saving} disabled={blocked} onClick={save}>{!month ? 'Gravar' : item.ocupado ? `Trocar os valores de ${month}` : `Gravar ${month}`}</Button>
        </>
      )}
    >
      {error ? <Alert tone="error">{error}</Alert> : !ready ? <Loading className="!py-10" /> : (
        <AccountsReview key={item.id} item={{ ...item, avisos: [...(item.ocupado ? [`${monthName(item.mes, { capital: true })} já tem valores. Ao gravar, eles são trocados pelos deste arquivo.`] : []), ...item.avisos] }} choices={choices} byId={byId} summary={summary} onChoose={choose}>
          {companies && (
            <Field label="Empresa" error={!item.empresa_certa ? item.empresa_nota ?? 'Escolha de quem é.' : undefined}>
              <span className="flex gap-2">
                <Select value={item.empresa?.id ?? ''} onChange={(e) => e.target.value && change({ companyId: e.target.value })} className="!w-[260px]"><option value="">Escolha</option>{companies.map((c) => <option key={c.id} value={c.id}>{c.trade_name || c.name}</option>)}</Select>
                {item.empresa && !item.empresa_certa && <Button className="!h-11" onClick={() => change({ companyId: item.empresa.id })}>É esta</Button>}
              </span>
            </Field>
          )}
          <Field label="Mês" error={!item.mes_certo ? (item.mes ? 'O arquivo não diz com certeza. Confirme.' : 'O arquivo não diz o mês.') : undefined}>
            <span className="flex gap-2">
              <Input type="month" value={item.mes ?? ''} onChange={(e) => /^\d{4}-\d{2}$/.test(e.target.value) && change({ mes: e.target.value })} className="!w-[190px]" />
              {item.mes && !item.mes_certo && <Button className="!h-11" onClick={() => change({ mes: item.mes })}>É este</Button>}
            </span>
          </Field>
        </AccountsReview>
      )}
    </Modal>
  );
};

export default ReviewModal;
