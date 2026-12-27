// Fichas técnicas: uma por modelo, com as colunas da planilha FICHA TECNICA, e o
// catálogo de componentes.
import React, { useCallback, useEffect, useId, useMemo, useState } from 'react';
import { Link, useNavigate, useOutletContext, useParams } from 'react-router-dom';
import { Plus, Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import http, { errorMessage } from '../../services/http';
import { Alert, Badge, Button, CanEdit, EmptyState, Field, IconButton, Input, Loading, Modal, Panel, Section, SheetLegend } from '../../components/ui';
import { useReadOnly } from '../../components/ui/readOnly';
import { useConfirm } from '../../components/ui/useConfirm';
import { CalcCell, NumberCell, SelectCell, SheetFrame, TextCell } from '../../components/ui/sheet';
import { cx } from '../../utils/cx';
import { moveOnKey } from '../../utils/input';
import { brl, modelLabel, money, pct, plural, REGIME_LABEL } from '../../utils/format';

const AddComponentRow = ({ materials, onAdd, colSpan }) => {
  const [text, setText] = useState('');
  const listId = useId();
  const submit = () => { const name = text.trim(); if (name) { setText(''); onAdd(name); } };
  return (
    <tr>
      <td className="input sticky-col">
        <input className="sheet-input" list={listId} placeholder="Novo componente…" aria-label="Novo componente: escolha da lista ou digite um nome" value={text} onChange={(e) => setText(e.target.value)} onBlur={submit} onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()} />
        <datalist id={listId}>{materials.map((m) => <option key={m.id} value={m.name} />)}</datalist>
      </td>
      <td colSpan={colSpan} className="calc" />
    </tr>
  );
};

const Ficha = ({ ctx, product }) => {
  const readOnly = useReadOnly();
  const { materials, painel, reload, enqueue, companyId } = ctx;
  const [confirm, confirmDialog] = useConfirm();
  const [data, setData] = useState(null);
  const [saving, setSaving] = useState(false);
  const navigate = useNavigate();
  const materialById = useMemo(() => new Map(materials.map((m) => [m.id, m])), [materials]);

  const fetchFicha = useCallback(() => http.get(`/pricing/ficha/${product.id}`).then((r) => r.data), [product.id]);
  useEffect(() => {
    let alive = true;
    fetchFicha().then((d) => { if (alive) setData(d); }).catch((e) => { if (alive) toast.error(errorMessage(e, 'Não foi possível abrir a ficha.')); });
    return () => { alive = false; };
    // o painel muda quando um percentual geral muda; a ficha depende dele
  }, [fetchFicha, painel.parametros]);

  const act = (action) => enqueue(async () => {
    setSaving(true);
    try {
      await action();
      const [fresh] = await Promise.all([fetchFicha(), reload(['materials', 'painel'])]);
      setData(fresh);
    } catch (e) { toast.error(errorMessage(e)); } finally { setSaving(false); }
  });

  if (!data) return <Loading label="Abrindo a ficha…" />;
  const { ficha, regime } = data;
  const { linhas, totais: t, custos, parametros: rates } = ficha;

  // A ficha é gravada inteira: parte sempre das linhas que estão no servidor na hora,
  // e não das que estavam na tela, para uma mudança não desfazer a anterior.
  const saveLines = async (change) => {
    const { ficha: now } = await fetchFicha();
    await http.post('/product-boms', { product_id: product.id, materials: change(now.linhas.map((l) => ({ material_id: l.material_id, quantity: l.quantidade }))) });
  };
  const isLine = (id, index) => (line, i, all) => (all[index]?.material_id === id ? i === index : i === all.findIndex((x) => x.material_id === id));
  const setQuantity = (id, index, quantity) => act(() => saveLines((now) => now.map((line, i, all) => (isLine(id, index)(line, i, all) ? { ...line, quantity } : line))));
  const removeLine = (id, index) => act(() => saveLines((now) => now.filter((line, i, all) => !isLine(id, index)(line, i, all))));
  const updateMaterial = (id, body) => act(() => http.put(`/materials/${id}`, body));
  const setPrice = (material, national, value) => {
    if (!material) return undefined;
    if (value > 0) return updateMaterial(material.id, { is_national: national, price: value });
    return Boolean(material.is_national) === national ? updateMaterial(material.id, { price: 0 }) : undefined;
  };
  const addComponent = (name) => act(async () => {
    const existing = materials.find((m) => m.name.trim().toLowerCase() === name.toLowerCase());
    const id = existing?.id ?? (await http.post('/materials', { company_id: companyId, name, price: 0, ipi_percent: 0, is_national: true })).data.id;
    await saveLines((now) => [...now, { material_id: id, quantity: 1 }]);
  });
  const removeProduct = async () => {
    if (!await confirm({ title: `Excluir o modelo ${modelLabel(product)}?`, description: 'A ficha técnica e os preços dele são apagados. Os componentes continuam no catálogo.', confirmLabel: 'Excluir modelo', danger: true })) return;
    try {
      await http.delete(`/products/${product.id}`);
      navigate('/precos/fichas', { replace: true });
      await reload(['painel', 'materials']);
      toast.success(`${modelLabel(product)} excluído.`);
    } catch (e) { toast.error(errorMessage(e)); }
  };

  const credits = [
    regime === 'LUCRO_REAL' && ['PIS', t.pis], regime === 'LUCRO_REAL' && ['COFINS', t.cofins],
    regime !== 'SIMPLES' && ['IPI', t.ipi], regime !== 'SIMPLES' && ['ICMS', t.icms],
  ].filter(Boolean);
  const regimes = [['LUCRO_REAL', custos.lucro_real], ['LUCRO_PRESUMIDO', custos.lucro_presumido], ['SIMPLES', custos.simples]];

  return (
    <div className="space-y-6">
      {confirmDialog}
      <Panel className="grid lg:grid-cols-[minmax(0,1fr)_minmax(0,1.3fr)] gap-6">
        <div className="space-y-4">
          <Field label="Nome do modelo"><Input key={product.name} readOnly={readOnly} defaultValue={product.name} onBlur={(e) => { const v = e.target.value.trim(); if (v && v !== product.name) act(() => http.put(`/products/${product.id}`, { name: v })); }} /></Field>
          <div className="flex items-end gap-3">
            <Field label="Código" className="w-[140px]"><Input key={product.sku} readOnly={readOnly} defaultValue={product.sku || ''} onBlur={(e) => { const v = e.target.value.trim(); if (v !== (product.sku || '')) act(() => http.put(`/products/${product.id}`, { sku: v })); }} /></Field>
            <Button edits variant="danger-ghost" icon={Trash2} className="!h-11" onClick={removeProduct}>Excluir modelo</Button>
          </div>
        </div>
        <div className="lg:border-l lg:border-line lg:pl-6">
          <p className="text-sm text-ink-2">Custo de compra no {REGIME_LABEL[regime]}</p>
          <p className="text-[34px] leading-tight font-heavy num">{brl(ficha.custo)}</p>
          <p className="mt-1 text-ink-2 num">
            {brl(t.com_ipi)} com IPI{credits.length > 0 && <>, menos {brl(credits.reduce((a, c) => a + c[1], 0))} de créditos: {credits.map(([k, v]) => `${k} ${money(v)}`).join(', ')}</>}.
          </p>
          <p className="mt-3 text-sm text-ink-2 num">Em outros regimes: {regimes.filter(([k]) => k !== regime).map(([k, v]) => `${REGIME_LABEL[k]} ${brl(v)}`).join('; ')}.</p>
        </div>
      </Panel>

      <Section title={plural(linhas.length, 'componente', 'componentes')} description={readOnly ? 'O valor de cada componente, sem IPI, e o crédito de imposto que ele gera.' : 'Digite o valor sem IPI na coluna do importado ou na do nacional: ela define o crédito de ICMS.'} actions={<SheetLegend />}>
        <SheetFrame maxHeight="70vh">
          <table className={cx('sheet min-w-[1180px]', saving && 'opacity-70')}>
            <thead className="sticky top-0 z-[3]">
              <tr>
                <th className="text-left sticky-col min-w-[270px]">Componente</th>
                <th className="text-left w-[110px]">NCM</th>
                <th className="text-right w-[70px]">Qtd.</th>
                <th className="text-right w-[110px]">Importado</th>
                <th className="text-right w-[110px]">Nacional</th>
                <th className="text-right w-[80px]">IPI</th>
                <th className="text-right">Com IPI</th>
                <th className="text-right">Créd. PIS<span className="block font-normal">{pct(rates.pis_credito)}</span></th>
                <th className="text-right">Créd. COFINS<span className="block font-normal">{pct(rates.cofins_credito)}</span></th>
                <th className="text-right">Créd. IPI</th>
                <th className="text-right">Créd. ICMS<span className="block font-normal">{pct(rates.icms_importado, 0)} imp., {pct(rates.icms_nacional, 0)} nac.</span></th>
                <th className="w-10"><span className="sr-only">Ações</span></th>
              </tr>
            </thead>
            <tbody>
              {linhas.map((l, index) => {
                const m = materialById.get(l.material_id);
                return (
                  <tr key={`${l.material_id}-${index}`}>
                    <td className={readOnly ? 'cell sticky-col' : 'input sticky-col'}>
                      <div className="flex items-center">
                        {readOnly ? <span className="flex-1">{l.nome}</span> : <input className="sheet-input" aria-label="Componente" defaultValue={l.nome} key={l.nome} onBlur={(e) => { const v = e.target.value.trim(); if (v && v !== l.nome) updateMaterial(l.material_id, { name: v }); }} onKeyDown={moveOnKey} />}
                        {m?.used_in > 1 && <span title={`Usado em ${m.used_in} fichas: mudar aqui muda o custo de todas`}><Badge tone="warn" className="mr-2">{m.used_in} fichas</Badge></span>}
                      </div>
                    </td>
                    <TextCell value={l.ncm} label="NCM" onCommit={(v) => updateMaterial(l.material_id, { ncm: v })} />
                    <NumberCell value={l.quantidade} format="qty" label="Quantidade" min={0.0001} onCommit={(v) => setQuantity(l.material_id, index, v)} />
                    <NumberCell value={m && !m.is_national ? Number(m.price) || null : null} format="money3" label="Valor importado, sem IPI" min={0} onCommit={(v) => setPrice(m, false, v)} />
                    <NumberCell value={m && m.is_national ? Number(m.price) || null : null} format="money3" label="Valor nacional, sem IPI" min={0} onCommit={(v) => setPrice(m, true, v)} />
                    <NumberCell value={l.ipi_percentual} format="percent" label="IPI" min={0} onCommit={(v) => updateMaterial(l.material_id, { ipi_percent: v })} />
                    <CalcCell value={l.com_ipi} strong />
                    <CalcCell value={l.pis_importado + l.pis_nacional} />
                    <CalcCell value={l.cofins_importado + l.cofins_nacional} />
                    <CalcCell value={l.ipi} />
                    <CalcCell value={l.icms_importado + l.icms_nacional} />
                    <td className="cell !px-1 text-center"><IconButton edits size="sm" variant="danger" icon={Trash2} label={`Tirar ${l.nome} da ficha`} disabled={saving} onClick={() => removeLine(l.material_id, index)} /></td>
                  </tr>
                );
              })}
              <CanEdit><AddComponentRow materials={materials} onAdd={addComponent} colSpan={11} /></CanEdit>
              <tr className="total">
                <td className="cell sticky-col">Total</td><td className="cell" /><td className="cell" />
                <td className="cell text-right num">{money(t.importado)}</td><td className="cell text-right num">{money(t.nacional)}</td><td className="cell" />
                {[t.com_ipi, t.pis, t.cofins, t.ipi, t.icms].map((v, i) => <td key={i} className="cell text-right num">{money(v)}</td>)}
                <td className="cell" />
              </tr>
            </tbody>
          </table>
        </SheetFrame>
        <CanEdit><p className="mt-3 text-sm text-ink-2 max-w-[80ch]">O valor de um componente é o mesmo em todas as fichas. Se ele está marcado com “fichas”, mudar o valor aqui muda o custo de todos esses modelos.</p></CanEdit>
      </Section>
    </div>
  );
};

const Catalog = ({ ctx }) => {
  const readOnly = useReadOnly();
  const { materials, run, companyId } = ctx;
  const [confirm, confirmDialog] = useConfirm();
  const [query, setQuery] = useState('');
  const parts = ['materials', 'painel'];
  const update = (m, body) => run(() => http.put(`/materials/${m.id}`, body), parts);
  const remove = async (m) => {
    if (await confirm({ title: `Excluir ${m.name}?`, description: 'O componente sai do catálogo.', confirmLabel: 'Excluir', danger: true })) run(() => http.delete(`/materials/${m.id}`), parts, `${m.name} excluído.`);
  };
  const shown = materials.filter((m) => `${m.name} ${m.ncm || ''}`.toLowerCase().includes(query.trim().toLowerCase()));

  return (
    <Section title="Catálogo de componentes" description="Tudo o que pode entrar em uma ficha. Só dá para excluir o que não está em nenhuma." actions={<Input type="search" placeholder="Procurar por nome ou NCM" aria-label="Procurar componente" value={query} onChange={(e) => setQuery(e.target.value)} className="!w-[260px] !h-10" />}>
      {confirmDialog}
      <SheetFrame maxHeight="72vh">
        <table className="sheet min-w-[860px]">
          <thead className="sticky top-0 z-[3]">
            <tr>
              <th className="text-left sticky-col min-w-[280px]">Componente</th><th className="text-left w-[130px]">NCM</th><th className="text-left w-[130px]">Origem</th>
              <th className="text-right w-[130px]">Valor sem IPI</th><th className="text-right w-[90px]">IPI</th><th className="text-right w-[90px]">Fichas</th><th className="w-10"><span className="sr-only">Ações</span></th>
            </tr>
          </thead>
          <tbody>
            {shown.map((m) => (
              <tr key={m.id}>
                <TextCell className="sticky-col" value={m.name} required label="Componente" onCommit={(v) => update(m, { name: v })} />
                <TextCell value={m.ncm || ''} label="NCM" onCommit={(v) => update(m, { ncm: v })} />
                <SelectCell value={m.is_national ? 'nacional' : 'importado'} label="Origem" onChange={(v) => update(m, { is_national: v === 'nacional' })}><option value="nacional">Nacional</option><option value="importado">Importado</option></SelectCell>
                <NumberCell value={Number(m.price)} format="money3" label="Valor sem IPI" min={0} onCommit={(v) => update(m, { price: v })} />
                <NumberCell value={Number(m.ipi_percent)} format="percent" label="IPI" min={0} onCommit={(v) => update(m, { ipi_percent: v })} />
                <CalcCell format="int" value={m.used_in} />
                <td className="cell !px-1 text-center"><IconButton edits size="sm" variant="danger" icon={Trash2} label={`Excluir ${m.name}`} disabled={m.used_in > 0} onClick={() => remove(m)} /></td>
              </tr>
            ))}
            {!query && !readOnly && (
              <tr>
                <TextCell key={`novo-${materials.length}`} className="sticky-col" value="" placeholder="Novo componente…" label="Novo componente" onCommit={(v) => v && run(() => http.post('/materials', { company_id: companyId, name: v, price: 0, ipi_percent: 0, is_national: true }), parts)} />
                <td colSpan={6} className="calc" />
              </tr>
            )}
          </tbody>
        </table>
      </SheetFrame>
      {query && shown.length === 0 && <p className="mt-3 text-ink-2">Nenhum componente com “{query}”.</p>}
    </Section>
  );
};

const NewModel = ({ open, onClose, onCreate }) => {
  const [form, setForm] = useState({ name: '', sku: '' });
  const submit = (e) => { e.preventDefault(); if (form.name.trim()) onCreate({ name: form.name.trim(), sku: form.sku.trim() }); };
  return (
    <Modal open={open} onClose={onClose} title="Novo modelo" description="Nasce com a ficha técnica vazia." size="sm" footer={<><Button onClick={onClose}>Cancelar</Button><Button variant="primary" type="submit" form="novo-modelo" disabled={!form.name.trim()}>Criar modelo</Button></>}>
      <form id="novo-modelo" onSubmit={submit} className="space-y-4">
        <Field label="Nome do modelo"><Input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} /></Field>
        <Field label="Código" hint="Curto, para aparecer nas tabelas. Ex.: X52."><Input value={form.sku} onChange={(e) => setForm({ ...form, sku: e.target.value })} /></Field>
      </form>
    </Modal>
  );
};

const FichasPage = () => {
  const ctx = useOutletContext();
  const { painel, run, companyId } = ctx;
  const { productId } = useParams();
  const [creating, setCreating] = useState(false);
  const navigate = useNavigate();
  const { produtos } = painel;
  const catalog = productId === 'componentes';
  const product = catalog ? null : produtos.find((p) => p.id === Number(productId)) ?? produtos[0];

  const create = async (body) => {
    setCreating(false);
    const res = await run(() => http.post('/products', { company_id: companyId, ...body }), ['painel'], `${body.sku || body.name} criado. Agora adicione os componentes.`);
    if (res?.data?.id) navigate(`/precos/fichas/${res.data.id}`);
  };
  const chip = (active) => cx('inline-flex items-center h-10 px-3.5 rounded-[6px] font-semibold text-sm border transition-colors', active ? 'bg-brand text-brand-ink border-transparent' : 'bg-surface border-line-strong hover:border-ink');

  return (
    <div className="space-y-6">
      <nav aria-label="Modelos" className="flex flex-wrap gap-2">
        {produtos.map((p) => (
          <Link key={p.id} to={`/precos/fichas/${p.id}`} aria-current={product?.id === p.id ? 'page' : undefined} className={chip(product?.id === p.id)} title={p.name}>
            {p.sku || p.name.slice(0, 18)}{p.itens === 0 && <span className="ml-1.5 font-normal opacity-80">vazia</span>}
          </Link>
        ))}
        <Button edits icon={Plus} onClick={() => setCreating(true)}>Novo modelo</Button>
        <Link to="/precos/fichas/componentes" aria-current={catalog ? 'page' : undefined} className={cx(chip(catalog), 'sm:ml-auto')}>Catálogo de componentes</Link>
      </nav>
      {catalog ? <Catalog ctx={ctx} /> : product ? <Ficha key={product.id} ctx={ctx} product={product} /> : <EmptyState title="Nenhum modelo ainda" description="A ficha técnica lista os componentes de cada modelo e dá o custo de compra." action={<Button edits variant="primary" onClick={() => setCreating(true)}>Criar o primeiro modelo</Button>} />}
      <NewModel key={String(creating)} open={creating} onClose={() => setCreating(false)} onCreate={create} />
    </div>
  );
};

export default FichasPage;
