// Todos os modelos em todos os canais. Clicar abre o preço lá em cima.
import React from 'react';
import { Link } from 'react-router-dom';
import { Alert, ButtonLink, Section } from '../../components/ui';
import { cx } from '../../utils/cx';
import { brl, channelLabel, modelLabel, money, plural, qty } from '../../utils/format';

/** O que falta para o preço sair, em duas palavras. */
const missing = (price, product, channel) => {
  if (!price) return 'sem preço';
  if (price.status === 'SEM_CUSTO') return 'falta a ficha';
  if (price.status === 'INVIAVEL') return 'encargos acima de 100%';
  return Number(channel.sales_target) > 0 ? 'falta o rateio' : 'falta a meta';
};

const PriceTable = ({ painel, selected, onOpen }) => {
  const { produtos, canais, precos, parametros } = painel;
  const priceOf = (p, c) => precos.find((x) => x.product_id === p.id && x.channel_id === c.id);
  const done = precos.filter((p) => p.status === 'OK').length;
  const withoutTarget = canais.filter((c) => !(Number(c.sales_target) > 0));
  const withoutShare = parametros.rateio_total ? [] : produtos.filter((p) => !(p.allocation_percent > 0));

  const reasons = [
    withoutTarget.length > 0 && `${withoutTarget.map(channelLabel).join(' e ')} ${withoutTarget.length === 1 ? 'está' : 'estão'} sem meta de venda`,
    withoutShare.length > 0 && `${plural(withoutShare.length, 'modelo está', 'modelos estão')} com 0% de rateio`,
  ].filter(Boolean);

  return (
    <Section title={`${done} de ${precos.length} preços calculados`} description="Preço sem IPI, com o preço com IPI embaixo quando há. Clique em um para abrir.">
      {done < precos.length && reasons.length > 0 && (
        <Alert tone="warning" className="mb-4" action={<ButtonLink edits to="/precos/canais" size="sm">Completar canais e rateio</ButtonLink>}>
          {reasons.join(', e ')}. Sem isso o sistema não sabe quanto da estrutura cabe em cada peça.
        </Alert>
      )}
      <div className="overflow-x-auto scroll-thin rounded-[10px] border border-line bg-surface">
        <table className="sheet" style={{ minWidth: 340 + canais.length * 140 }}>
          <thead>
            <tr>
              <th className="text-left sticky-col">Modelo</th>
              <th className="text-right">Custo de compra</th>
              {canais.map((c) => <th key={c.id} className="text-right">{channelLabel(c)}</th>)}
            </tr>
          </thead>
          <tbody>
            {produtos.map((p) => (
              <tr key={p.id}>
                <td className="cell sticky-col !h-[52px] min-w-[180px] max-w-[320px]">
                  <Link to={`/precos/fichas/${p.id}`} className="block hover:underline" title="Abrir a ficha técnica">
                    <span className="block font-semibold">{modelLabel(p)}</span>
                    {p.sku && <span className="block text-xs text-ink-2 truncate">{p.name}</span>}
                  </Link>
                </td>
                <td className="cell text-right num">{p.itens > 0 ? money(p.custo) : <span className="text-ink-2">sem ficha</span>}</td>
                {canais.map((c) => {
                  const price = priceOf(p, c);
                  const active = selected.productId === p.id && selected.channelId === c.id;
                  const ok = price?.status === 'OK';
                  return (
                    <td key={c.id} className="!p-0">
                      <button
                        type="button"
                        aria-current={active || undefined}
                        onClick={() => onOpen(p.id, c.id)}
                        className={cx('w-full h-full min-h-[52px] px-2.5 text-right hover:bg-surface-3', active && 'bg-brand-soft shadow-[inset_0_0_0_2px_var(--ink)]')}
                      >
                        {ok ? (
                          <>
                            <span className="block font-semibold num">{brl(price.preco_venda_sugerido)}</span>
                            <span className="block text-xs text-ink-2 num">
                              {price.ipi_percentual > 0 && `com IPI ${money(price.preco_venda_com_ipi)}, `}{qty(price.quantidade_mes, 0)} peças/mês{Number(c.profit_margin_percent) === 0 && ', lucro zero'}
                            </span>
                          </>
                        ) : <span className="text-sm text-ink-2">{missing(price, p, c)}</span>}
                      </button>
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Section>
  );
};

export default PriceTable;
