// Detalhamento do mês, conta por conta: de quem veio e para quem foi o dinheiro.
import React, { useState } from 'react';
import { Plus, Search, Trash2 } from 'lucide-react';
import { Button, IconButton, Input, Section } from '../../components/ui';
import { NumberCell, SelectCell, SheetFrame, TextCell } from '../../components/ui/sheet';
import { brl, money, plural } from '../../utils/format';

const PAGE = 40;

const DetailsTable = ({ details, categories, partners, onChange }) => {
  const [query, setQuery] = useState('');
  const [limit, setLimit] = useState(PAGE);
  const edit = (key, patch) => onChange(details.map((d) => (d._key === key ? { ...d, ...patch } : d)));
  const remove = (key) => onChange(details.filter((d) => d._key !== key));
  const add = (type) => { setQuery(''); onChange([{ _key: `n${Date.now()}`, type, category_id: '', partner_id: '', description: '', amount: 0 }, ...details]); };

  const total = (type) => details.filter((d) => (d.type === 'REVENUE') === (type === 'REVENUE')).reduce((a, d) => a + Number(d.amount || 0), 0);
  // As categorias de verdade primeiro; as da importação de balancete, no fim.
  const options = [...categories].sort((a, b) => /\(Balancete\)$/.test(a.name) - /\(Balancete\)$/.test(b.name));
  const q = query.trim().toLowerCase();
  const found = q ? details.filter((d) => `${d.description || ''} ${d.category_name || ''}`.toLowerCase().includes(q)) : details;
  const shown = found.slice(0, limit);

  return (
    <Section
      title="Detalhamento por conta"
      description="Opcional. Alimenta as contas da DRE e o ranking de clientes e fornecedores. O balancete já traz tudo preenchido."
      actions={<><Button size="sm" icon={Plus} onClick={() => add('REVENUE')}>Entrada</Button><Button size="sm" icon={Plus} onClick={() => add('EXPENSE')}>Saída</Button></>}
    >
      {details.length === 0 ? <p className="text-ink-2">Nenhuma conta detalhada neste mês.</p> : (
        <>
          <div className="mb-3 flex flex-wrap items-center gap-x-6 gap-y-2">
            {details.length > 12 && (
              <span className="relative"><Search size={16} aria-hidden="true" className="absolute left-3 top-1/2 -translate-y-1/2 text-ink-2" />
                <Input type="search" aria-label="Procurar conta" placeholder="Procurar conta" value={query} onChange={(e) => { setQuery(e.target.value); setLimit(PAGE); }} className="!h-10 !w-[240px] !pl-9" /></span>
            )}
            <p className="text-sm text-ink-2 num">{plural(details.length, 'conta', 'contas')}: {brl(total('REVENUE'))} de entradas e {brl(total('EXPENSE'))} de saídas.</p>
          </div>
          <SheetFrame maxHeight="70vh">
            <table className="sheet min-w-[900px]">
              <thead className="sticky top-0 z-[3]">
                <tr><th className="text-left w-[110px]">Tipo</th><th className="text-left">Conta ou histórico</th><th className="text-left w-[240px]">Categoria</th><th className="text-left w-[200px]">Cliente ou fornecedor</th><th className="text-right w-[140px]">Valor</th><th className="w-10"><span className="sr-only">Ações</span></th></tr>
              </thead>
              <tbody>
                {shown.map((d) => (
                  <tr key={d._key}>
                    <SelectCell value={d.type} label="Tipo" onChange={(v) => edit(d._key, { type: v, category_id: '', partner_id: '' })}><option value="REVENUE">Entrada</option><option value="EXPENSE">Saída</option></SelectCell>
                    <TextCell value={d.description || ''} label="Conta ou histórico" onCommit={(v) => edit(d._key, { description: v })} />
                    <SelectCell value={d.category_id ?? ''} label="Categoria" onChange={(v) => edit(d._key, { category_id: v })}>
                      <option value="">Sem categoria</option>
                      {options.filter((c) => c.type === d.type).map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                    </SelectCell>
                    <SelectCell value={d.partner_id ?? ''} label="Cliente ou fornecedor" onChange={(v) => edit(d._key, { partner_id: v })}>
                      <option value="">Nenhum</option>
                      {partners.filter((p) => (d.type === 'REVENUE' ? p.type !== 'SUPPLIER' : p.type !== 'CLIENT')).map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
                    </SelectCell>
                    <NumberCell value={Number(d.amount || 0)} label="Valor" onCommit={(v) => edit(d._key, { amount: v })} />
                    <td className="cell !px-1 text-center"><IconButton size="sm" variant="danger" icon={Trash2} label="Remover linha" onClick={() => remove(d._key)} /></td>
                  </tr>
                ))}
                {q && <tr className="total"><td className="cell" colSpan={4}>{plural(found.length, 'conta encontrada', 'contas encontradas')}</td><td className="cell text-right num">{money(found.reduce((a, d) => a + Number(d.amount || 0), 0))}</td><td className="cell" /></tr>}
              </tbody>
            </table>
          </SheetFrame>
          {found.length > limit && <Button className="mt-3" onClick={() => setLimit(found.length)}>Mostrar as outras {found.length - limit}</Button>}
        </>
      )}
    </Section>
  );
};

export default DetailsTable;
