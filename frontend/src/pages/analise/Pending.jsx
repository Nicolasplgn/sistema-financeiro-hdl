// O que falta fazer: cada item leva direto à tela que resolve.
import React from 'react';
import { CheckCircle2 } from 'lucide-react';
import { toast } from 'sonner';
import http, { errorMessage } from '../../services/http';
import { Button, ButtonLink, Section } from '../../components/ui';

const Item = ({ item, primary, onDismiss }) => (
  <li className="flex flex-wrap sm:flex-nowrap items-center gap-x-4 gap-y-3 py-3.5 border-t border-line first:border-t-0">
    <div className="flex-1 min-w-[220px]">
      <p className="font-semibold">{item.titulo}</p>
      <p className="text-sm text-ink-2">{item.detalhe}</p>
    </div>
    <div className="flex flex-wrap gap-2">
      {item.dispensavel && <Button size="sm" variant="ghost" onClick={() => onDismiss(item)}>Já conferi</Button>}
      <ButtonLink size="sm" to={item.acao.para} variant={primary ? 'primary' : 'secondary'}>{item.acao.texto}</ButtonLink>
    </div>
  </li>
);

const Pending = ({ items, companyId, onChange }) => {
  const dismiss = async (item) => {
    try {
      await http.post('/overview/dismiss', { companyId, id: item.id });
      onChange();
      toast.success('Marcado como conferido.', {
        action: { label: 'Desfazer', onClick: () => http.delete('/overview/dismiss', { params: { companyId, id: item.id } }).then(onChange) },
      });
    } catch (e) { toast.error(errorMessage(e)); }
  };
  if (items.length === 0) {
    return (
      <Section title="O que falta fazer">
        <p className="flex items-center gap-2.5 text-ink-2"><CheckCircle2 size={18} className="text-pos shrink-0" /> Nada pendente por enquanto.</p>
      </Section>
    );
  }
  const todo = items.filter((i) => i.nivel === 'acao');
  const check = items.filter((i) => i.nivel !== 'acao');
  return (
    <div className="grid gap-8 lg:grid-cols-2 items-start">
      {todo.length > 0 && <Section title="O que falta fazer"><ul>{todo.map((i, n) => <Item key={i.id} item={i} primary={n === 0} onDismiss={dismiss} />)}</ul></Section>}
      {check.length > 0 && <Section title="Vale conferir"><ul>{check.map((i) => <Item key={i.id} item={i} onDismiss={dismiss} />)}</ul></Section>}
    </div>
  );
};

export default Pending;
