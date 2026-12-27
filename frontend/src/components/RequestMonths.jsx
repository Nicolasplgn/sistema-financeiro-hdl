// Mês que falta: quem lança vai direto ao envio; o cliente pede à contabilidade e acompanha.
import React, { useState } from 'react';
import { Check, Upload } from 'lucide-react';
import { toast } from 'sonner';
import http, { errorMessage } from '../services/http';
import { Button, ButtonLink, Input } from './ui';
import { monthName } from '../utils/format';

const day = (v) => new Date(v).toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' });

/** Pedidos abertos da empresa. Sem escritório do outro lado não há a quem pedir. */
const RequestMonths = ({ company, months, requests, onChanged }) => {
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const open = requests.filter((r) => months.includes(r.mes));
  const left = months.filter((m) => !open.some((r) => r.mes === m));

  const send = async (path, list, body) => {
    setBusy(true);
    try {
      for (const month of list) await http.post(path, { companyId: company.id, month, ...body });
      toast.success(path === '/requests' ? 'Pedido enviado à contabilidade.' : 'Pedido cancelado.');
      setNote('');
    } catch (e) { toast.error(errorMessage(e)); } finally { setBusy(false); onChanged(); }
  };

  if (company.can_write) {
    return (
      <div>
        {open.map((r) => <p key={r.mes} className="mb-3">{r.por || 'O cliente'} pediu {monthName(r.mes)} em {day(r.desde)}{r.nota ? `: “${r.nota}”` : '.'}</p>)}
        <div className="flex flex-wrap gap-2">
          <ButtonLink to="/planilhas" variant="primary" icon={Upload}>Enviar balancete ou DRE</ButtonLink>
          <ButtonLink to={`/dre/meses/${months[0]}`}>Digitar os valores</ButtonLink>
        </div>
      </div>
    );
  }
  if (!company.office_id) return <p className="text-ink-2">Fale com quem administra o sistema para lançar o mês.</p>;
  return (
    <div className="space-y-4">
      {open.map((r) => (
        <p key={r.mes} className="flex flex-wrap items-center gap-x-3 gap-y-1">
          <span className="inline-flex items-center gap-1.5 font-semibold text-pos"><Check size={16} aria-hidden="true" /> {monthName(r.mes, { capital: true, year: false })} pedido em {day(r.desde)}</span>
          {r.nota && <span className="text-ink-2">“{r.nota}”</span>}
          <Button size="sm" variant="ghost" disabled={busy} onClick={() => send('/requests/cancel', [r.mes])}>Cancelar</Button>
        </p>
      ))}
      {left.length > 0 && (
        <form className="flex flex-wrap items-center gap-2" onSubmit={(e) => { e.preventDefault(); send('/requests', left, { note }); }}>
          <Input value={note} maxLength={300} onChange={(e) => setNote(e.target.value)} aria-label="Recado para a contabilidade" placeholder="Recado, se quiser" className="!w-[260px]" />
          <Button type="submit" variant="primary" loading={busy} className="!h-11">Pedir à contabilidade</Button>
        </form>
      )}
    </div>
  );
};

export default RequestMonths;
