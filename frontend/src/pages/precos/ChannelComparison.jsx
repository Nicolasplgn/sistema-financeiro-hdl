// O mesmo modelo em todos os canais, lado a lado: as planilhas MARKUP e TRIBUTOS
// de cada canal em uma tabela só.
import React, { useEffect, useState } from 'react';
import http, { errorMessage } from '../../services/http';
import { Badge, LoadError, Loading, Section } from '../../components/ui';
import { SheetFrame } from '../../components/ui/sheet';
import { SplitBar, Swatch } from '../../components/money';
import { brl, channelLabel, money, pct, qty, STATUS_LABEL } from '../../utils/format';
import { composition, GROUPS } from './composition';

const ChannelComparison = ({ painel, productId, selectedId, onOpen }) => {
  const [state, setState] = useState({ painel: null, productId: null, list: null, error: null });

  useEffect(() => {
    let alive = true;
    Promise.all(painel.canais.map((c) => http.get('/price-calc', { params: { productId, channelId: c.id } }).then((r) => r.data)))
      .then((list) => { if (alive) setState({ painel, productId, list, error: null }); })
      .catch((e) => { if (alive) setState({ painel, productId, list: null, error: errorMessage(e, 'Não foi possível comparar os canais.') }); });
    return () => { alive = false; };
  }, [painel, productId]);

  if (state.painel !== painel || state.productId !== productId) return <Loading label="Calculando todos os canais…" />;
  if (state.error) return <LoadError>{state.error}</LoadError>;

  const { list } = state;
  const ok = list.filter((r) => r.markup.status === 'OK');
  const best = ok.length > 1 ? ok.reduce((a, b) => (b.markup.lucro.liquido_total > a.markup.lucro.liquido_total ? b : a)) : null;
  const span = list.length + 1;
  const row = (label, read, { format = money, strong, always } = {}) => (
    <tr key={label} className={strong ? 'total' : undefined}>
      <td className={`cell sticky-col ${strong ? '' : 'bg-surface'}`}>{label}</td>
      {list.map((r) => {
        const v = r.markup.status === 'OK' || always ? read(r) : null;
        return <td key={r.canal.id} className="cell text-right num">{v === null || v === undefined ? <span className="text-ink-3">—</span> : format(v)}</td>;
      })}
    </tr>
  );
  const group = (label, nature) => <tr key={label} className="group"><td colSpan={span}><span className="inline-flex items-center gap-2">{nature && <Swatch nature={nature} />}{label}</span></td></tr>;
  const charge = (r, key) => r.markup.encargos.find((e) => e.key === key)?.percentual ?? null;
  const labelOf = (key) => list[0].markup.encargos.find((e) => e.key === key)?.label ?? key;

  return (
    <div className="space-y-8">
      {ok.length > 0 && (
        <Section title="De cada R$ 100 vendidos" description="Quanto cada canal deixa em custo, imposto, venda, estrutura e lucro.">
          <div className="flex flex-wrap gap-x-5 gap-y-1 mb-4 text-sm">
            {[...GROUPS].reverse().map((g) => <span key={g.id} className="inline-flex items-center gap-2"><Swatch nature={g.nature} />{g.label}</span>)}
          </div>
          <div className="space-y-4">
            {ok.map((r) => {
              const parts = [...composition(r.markup)].reverse();
              return (
                <div key={r.canal.id} className="grid sm:grid-cols-[220px_minmax(0,1fr)] gap-x-5 gap-y-1.5 items-center">
                  <p><span className="font-semibold">{channelLabel(r.canal)}</span> <span className="num text-ink-2">{brl(r.markup.preco_venda_sugerido)}</span></p>
                  <div>
                    <SplitBar parts={parts} height={30} />
                    <div className="hidden md:flex gap-[2px] text-xs text-ink-2 num mt-1">
                      {parts.filter((p) => p.value > 0).map((p) => <span key={p.id} style={{ flexGrow: p.percent, flexBasis: 0 }} className="min-w-0 truncate">{p.percent >= 5 ? pct(p.percent, 1) : ''}</span>)}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </Section>
      )}

      <Section title="Linha por linha">
        <SheetFrame>
          <table className="sheet" style={{ minWidth: 280 + list.length * 160 }}>
            <thead>
              <tr>
                <th className="text-left sticky-col min-w-[260px]">Por peça, salvo quando indicado</th>
                {list.map((r) => (
                  <th key={r.canal.id} className="text-right min-w-[150px] !whitespace-normal align-bottom">
                    <button type="button" onClick={() => onOpen(r.canal.id)} className="text-ink hover:underline" aria-current={r.canal.id === selectedId || undefined}>{channelLabel(r.canal)}</button>
                    {r.markup.status !== 'OK' && <span className="block font-normal text-warn">{STATUS_LABEL[r.markup.status]}</span>}
                    {best?.canal.id === r.canal.id && best.markup.lucro.liquido_total > 0 && <span className="block mt-1"><Badge tone="pos">maior lucro no mês</Badge></span>}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {group('Preço', 'revenue')}
              {row('Preço sugerido', (r) => r.markup.preco_venda_sugerido, { strong: true })}
              {row('Preço com IPI', (r) => r.markup.preco_venda_com_ipi)}
              {row('Preço de tabela', (r) => r.markup.valor_com_desconto_fora)}
              {group('Custo da ficha técnica', 'buy')}
              {row('Custo de compra', (r) => r.markup.preco_compra, { always: true })}
              {['tributos', 'venda', 'estrutura', 'lucro'].map((id) => {
                const g = GROUPS.find((x) => x.id === id);
                return [
                  group(`${g.label}, % do preço`, g.nature),
                  ...g.keys.map((k) => row(labelOf(k), (r) => charge(r, k), { format: pct, always: true })),
                ];
              })}
              {row('Soma dos encargos', (r) => r.markup.total_percentual, { format: pct, strong: true, always: true })}
              {group('Imposto a pagar', 'tax')}
              {row('Impostos da venda', (r) => r.tributos.venda?.total)}
              {row('Crédito da compra', (r) => r.tributos.compra.total_com_icms, { always: true })}
              {row('Imposto a pagar, com IR e CSLL', (r) => r.tributos.devido?.total, { strong: true })}
              {row('Carga efetiva', (r) => r.tributos.devido?.aliquota_efetiva, { format: pct })}
              {group('No mês', 'profit')}
              {row('Meta de venda do canal', (r) => Number(r.canal.sales_target), { always: true })}
              {row('Venda atribuída ao modelo', (r) => r.markup.valor_venda_atribuido, { always: true })}
              {row('Peças para bater a meta', (r) => r.markup.quantidade_mes, { format: (v) => qty(v, 0) })}
              {row('Lucro líquido por peça', (r) => r.markup.lucro.liquido_unitario)}
              {row('Lucro líquido no mês', (r) => r.markup.lucro.liquido_total, { strong: true })}
            </tbody>
          </table>
        </SheetFrame>
      </Section>
    </div>
  );
};

export default ChannelComparison;
