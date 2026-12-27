// Um preço de cada vez: do que ele é feito, ajuste ao vivo e, embaixo, todos os
// preços, a conta completa, os impostos e os canais lado a lado.
import React, { useMemo, useState } from 'react';
import { useNavigate, useOutletContext, useParams, useSearchParams } from 'react-router-dom';
import { FileSpreadsheet } from 'lucide-react';
import { Button, ButtonLink, EmptyState, Field, LoadError, Loading, Segmented, Select } from '../../components/ui';
import { ReadOnly, useReadOnly } from '../../components/ui/readOnly';
import { cx } from '../../utils/cx';
import { brl, channelLabel } from '../../utils/format';
import { usePriceCalc } from './usePriceCalc';
import PriceHero from './PriceHero';
import MissingBase from './MissingBase';
import ChangesBar from './ChangesBar';
import PriceTable from './PriceTable';
import PriceAccount from './PriceAccount';
import PriceTaxes from './PriceTaxes';
import ChannelComparison from './ChannelComparison';

const VIEWS = [
  { id: 'todos', label: 'Todos os preços' },
  { id: 'conta', label: 'A conta completa' },
  { id: 'impostos', label: 'Impostos deste preço' },
  { id: 'canais', label: 'Comparar canais' },
];

const EMPTY = { channel: {} };

/** Detalhe de um preço. É recriado a cada troca de modelo ou canal, então o teste não vaza de um para outro. */
const PriceDetail = ({ ctx, product, channel, canSave }) => {
  const { painel, savePainel } = ctx;
  const [sim, setSim] = useState(EMPTY);
  const [params, setParams] = useSearchParams();
  const view = VIEWS.some((v) => v.id === params.get('ver')) ? params.get('ver') : 'todos';
  const navigate = useNavigate();

  const overrides = useMemo(() => {
    const o = {};
    if (Object.keys(sim.channel).length > 0) o.channel = sim.channel;
    if (sim.allocation_percent !== undefined) o.allocation_percent = sim.allocation_percent;
    if (sim.ipi_tier !== undefined) o.ipi_tier = sim.ipi_tier;
    return Object.keys(o).length > 0 ? o : undefined;
  }, [sim]);

  const { result, error } = usePriceCalc({ productId: product.id, channelId: channel.id, overrides, version: painel });

  /** Muda um campo do canal só no teste; voltar ao valor gravado tira a mudança. */
  const setChannelField = (field, value) => setSim((s) => {
    const next = { ...s.channel };
    if (Math.abs(Number(channel[field] || 0) - value) < 1e-9) delete next[field]; else next[field] = value;
    return { ...s, channel: next };
  });
  const setAllocation = (value) => setSim((s) => ({ ...s, allocation_percent: Math.abs(product.allocation_percent - value) < 1e-9 ? undefined : value }));
  const setTier = (tier) => setSim((s) => ({ ...s, ipi_tier: (product.ipi_tiers[channel.id] ?? 2) === tier ? undefined : tier }));

  const save = async () => {
    const body = {};
    if (Object.keys(sim.channel).length > 0) body.canais = [{ id: channel.id, ...sim.channel }];
    if (sim.allocation_percent !== undefined) body.produtos = [{ id: product.id, allocation_percent: sim.allocation_percent }];
    if (sim.ipi_tier !== undefined) body.faixas_ipi = [{ product_id: product.id, channel_id: channel.id, ipi_tier: sim.ipi_tier }];
    if (await savePainel(body, 'Preço salvo.')) setSim(EMPTY);
  };

  const editor = { sim, setChannelField, setAllocation, setTier };

  if (error && !result) return <LoadError>{error}</LoadError>;
  if (!result) return <Loading label="Calculando…" />;
  const ok = result.markup.status === 'OK';

  return (
    <>
      {ok || result.markup.status === 'INVIAVEL'
        ? <PriceHero result={result} product={product} channel={channel} editor={editor} />
        : <MissingBase result={result} product={product} channel={channel} editor={editor} />}

      <div className="space-y-5">
        <div className="overflow-x-auto scroll-none"><Segmented className="!flex-nowrap min-w-max" label="O que ver" items={VIEWS} value={view} onChange={(v) => setParams(v === 'todos' ? {} : { ver: v }, { replace: true, preventScrollReset: true })} /></div>
        {view === 'todos' && <PriceTable painel={painel} selected={{ productId: product.id, channelId: channel.id }} onOpen={(p, c) => navigate(`/precos/${p}/${c}`)} />}
        {view === 'conta' && <PriceAccount result={result} channel={channel} editor={editor} />}
        {view === 'impostos' && <PriceTaxes result={result} />}
        {view === 'canais' && <ChannelComparison painel={painel} productId={product.id} selectedId={channel.id} onOpen={(c) => navigate(`/precos/${product.id}/${c}?ver=canais`)} />}
      </div>

      <ChangesBar sim={sim} product={product} channel={channel} products={painel.produtos.length} loss={ok && result.canal.profit_margin_percent < 0} onReset={() => setSim(EMPTY)} onSave={canSave ? save : null} />
    </>
  );
};

const PrecosPage = () => {
  const readOnly = useReadOnly();
  const ctx = useOutletContext();
  const { painel, openImport } = ctx;
  const { productId, channelId } = useParams();
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const { produtos, canais, precos } = painel;

  if (produtos.length === 0 || canais.length === 0) {
    return (
      <EmptyState
        title={readOnly ? 'Ainda não há preços aqui' : 'Monte o primeiro preço'}
        description={readOnly ? 'Quando os produtos e os canais de venda forem cadastrados, os preços aparecem nesta tela.' : 'Um preço precisa de um canal de venda (com meta e impostos) e de um modelo com ficha técnica. Se você já usa as planilhas de markup, carregue todas de uma vez.'}
        action={(
          <>
            <Button edits variant="primary" icon={FileSpreadsheet} onClick={openImport}>Carregar planilhas</Button>
            {canais.length === 0 ? <ButtonLink edits to="/precos/canais">Criar canal de venda</ButtonLink> : <ButtonLink edits to="/precos/fichas">Criar modelo</ButtonLink>}
          </>
        )}
      />
    );
  }

  // Preço do endereço; sem ele, o primeiro que já tem conta fechada.
  const first = precos.find((p) => p.status === 'OK');
  const product = produtos.find((p) => p.id === Number(productId)) ?? produtos.find((p) => p.id === first?.product_id) ?? produtos[0];
  const channel = canais.find((c) => c.id === Number(channelId)) ?? canais.find((c) => c.id === first?.channel_id) ?? canais[0];
  const query = params.toString() ? `?${params}` : '';
  const open = (p, c) => navigate(`/precos/${p}/${c}${query}`);

  return (
    <div className="space-y-8">
      <div className="flex flex-wrap items-end gap-x-6 gap-y-4">
        <Field label="Modelo" className="w-full sm:w-[320px]">
          <Select value={product.id} onChange={(e) => open(e.target.value, channel.id)}>
            {produtos.map((p) => <option key={p.id} value={p.id}>{p.sku ? `${p.sku}, ${p.name}` : p.name}</option>)}
          </Select>
        </Field>
        <div role="radiogroup" aria-label="Canal de venda" className="flex flex-wrap gap-2 flex-1">
          {canais.map((c) => {
            const price = precos.find((p) => p.product_id === product.id && p.channel_id === c.id);
            const active = c.id === channel.id;
            return (
              <button
                key={c.id}
                type="button"
                role="radio"
                aria-checked={active}
                onClick={() => open(product.id, c.id)}
                className={cx('text-left px-3.5 py-2 rounded-[8px] border min-w-[136px] flex-1 sm:flex-none transition-colors', active ? 'border-ink bg-surface ring-1 ring-ink' : 'border-line-strong bg-transparent hover:border-ink')}
              >
                <span className="block text-sm font-semibold">{channelLabel(c)}</span>
                <span className="block text-sm text-ink-2 num">{price?.status === 'OK' ? brl(price.preco_venda_sugerido) : 'sem preço'}</span>
              </button>
            );
          })}
        </div>
      </div>
      {/* Testar um preço não grava nada: vale também para quem só consulta. */}
      <ReadOnly.Provider value={false}><PriceDetail key={`${product.id}:${channel.id}`} ctx={ctx} product={product} channel={channel} canSave={!readOnly} /></ReadOnly.Provider>
    </div>
  );
};

export default PrecosPage;
