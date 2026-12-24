// O preço em destaque: valor, lucro ao vivo e do que ele é feito.
import React, { useRef, useState } from 'react';
import { Panel } from '../../components/ui';
import { SplitColumn, Swatch } from '../../components/money';
import { NATURE } from '../../utils/money';
import { brl, channelLabel, modelLabel, money, pct, pctShort, toInput, toNumber } from '../../utils/format';
import { openOnMouseDown } from '../../utils/input';
import { chargesWithoutProfit, composition } from './composition';

/** Campo numérico que só aplica ao sair ou no Enter; Esc desfaz. */
const CommitInput = ({ value, onCommit, prefix, suffix, label, width = 'w-[150px]' }) => {
  const [text, setText] = useState(null);
  const shown = text ?? (value === null ? '' : toInput(Math.round(value * 100) / 100));
  const cancelled = useRef(false);
  const commit = () => {
    if (!cancelled.current && text !== null && text.trim() !== '' && text !== toInput(Math.round(value * 100) / 100)) onCommit(toNumber(text));
    cancelled.current = false;
    setText(null);
  };
  return (
    <label className={width}>
      <span className="block text-sm text-ink-2 mb-1">{label}</span>
      <span className="flex items-center h-11 rounded-[6px] border border-line-strong bg-surface hover:border-ink-3 focus-within:border-ink focus-within:ring-1 focus-within:ring-ink">
        {prefix && <span className="pl-3 text-ink-2">{prefix}</span>}
        <input
          className="flex-1 min-w-0 bg-transparent h-full px-2.5 outline-none num font-semibold"
          inputMode="decimal"
          value={shown}
          onMouseDown={openOnMouseDown}
          onFocus={(e) => { setText(shown); e.target.select(); }}
          onChange={(e) => setText(e.target.value)}
          onBlur={commit}
          onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur(); if (e.key === 'Escape') { cancelled.current = true; e.currentTarget.blur(); } }}
        />
        {suffix && <span className="pr-3 text-ink-2">{suffix}</span>}
      </span>
    </label>
  );
};

const PriceHero = ({ result, product, channel, editor }) => {
  const m = result.markup;
  const ok = m.status === 'OK';
  const others = chargesWithoutProfit(m);
  const profit = Number(result.canal.profit_margin_percent || 0);
  // Acima disto os encargos encostam em 100% e o preço dispara.
  const max = Math.max(1, Math.min(60, Math.floor(100 - others - 1)));
  const [drag, setDrag] = useState(null);
  const shownProfit = drag ?? profit;
  const setProfit = (v) => editor.setChannelField('profit_margin_percent', Math.round(v * 10000) / 10000);
  const parts = ok ? composition(m) : [];
  const perUnit = ok ? m.lucro.antes_ir_cs : null;

  const sentence = !ok
    ? null
    : Math.abs(perUnit) < 0.005
      ? 'Neste preço o lucro é zero: ele só cobre os custos.'
      : perUnit > 0
        ? `Sobram ${brl(perUnit)} por peça antes de IR e CSLL, ou ${brl(m.lucro.liquido_unitario)} depois deles.`
        : `Neste preço cada peça vendida dá ${brl(-perUnit)} de prejuízo.`;

  return (
    <Panel padded={false} className="grid grid-cols-[minmax(0,1fr)] lg:grid-cols-[minmax(0,1fr)_minmax(0,1.15fr)]">
      <div className="p-5 sm:p-8 flex flex-col min-w-0">
        <h2 className="text-lg font-heavy">{modelLabel(product)} em {channelLabel(channel)}</h2>
        {ok ? (
          <>
            <p className="mt-3 text-[46px] sm:text-[56px] leading-none font-heavy num [font-stretch:92%]" aria-live="polite">{brl(m.preco_venda_sugerido)}</p>
            {/* Altura fixa: a frase muda de tamanho enquanto o controle de lucro é arrastado. */}
            <div className="mt-3 min-h-[68px]">
              <p className="text-ink-2 max-w-[46ch]">{sentence}</p>
              <p className="mt-1 text-sm text-ink-2">
                {m.ipi_valor > 0 ? <>Com IPI, <span className="num">{brl(m.preco_venda_com_ipi)}</span>. </> : 'Sem IPI nesta faixa. '}
                De tabela, para poder dar {pct(m.desconto_fora_percentual, 0)} de desconto: <span className="num">{brl(m.valor_com_desconto_fora)}</span>.
              </p>
            </div>
          </>
        ) : (
          <>
            <p className="mt-3 text-2xl font-heavy text-neg">Nenhum preço fecha esta conta</p>
            <p className="mt-2 text-ink-2 max-w-[46ch]">Os encargos somam {pct(m.total_percentual)} da venda. Eles precisam ficar abaixo de 100% para sobrar algo para pagar o custo da peça. Aumente a meta do canal, mude o rateio ou reduza a estrutura.</p>
          </>
        )}

        <div className="mt-auto pt-8">
          <div className="flex items-baseline justify-between">
            <label htmlFor="lucro" className="font-semibold">Lucro desejado</label>
            <span className="text-lg font-heavy num">{pct(shownProfit, 1)}</span>
          </div>
          <input
            id="lucro"
            type="range"
            className="slider mt-1"
            min={0}
            max={max}
            step={0.5}
            value={Math.min(max, Math.max(0, shownProfit))}
            style={{ '--slider': NATURE.profit.color, '--fill': `${(Math.min(max, Math.max(0, shownProfit)) / max) * 100}%` }}
            onChange={(e) => { const v = Number(e.target.value); setDrag(v); setProfit(v); }}
            onPointerUp={() => setDrag(null)}
            onBlur={() => setDrag(null)}
          />
          <div className="mt-4 flex flex-wrap gap-3">
            <CommitInput label="Ou digite o lucro" suffix="%" value={profit} onCommit={setProfit} />
            {m.preco_compra > 0 && (
              <CommitInput
                label="Ou o preço que quer cobrar"
                prefix="R$"
                width="w-[200px]"
                value={ok ? m.preco_venda_sugerido : null}
                onCommit={(price) => { if (price > 0) setProfit(100 * (1 - m.preco_compra / price) - others); }}
              />
            )}
          </div>
          <p className="mt-3 text-sm text-ink-2">Teste à vontade. Nada é gravado até você salvar.</p>
        </div>
      </div>

      <div className="p-5 sm:p-8 min-w-0 border-t lg:border-t-0 lg:border-l border-line">
        <h3 className="font-semibold mb-4">Do que este preço é feito</h3>
        {ok ? (
          <div className="flex gap-2.5 sm:gap-5">
            <SplitColumn parts={parts} width={null} className="shrink-0 w-4 sm:w-14 min-h-[320px]" />
            <table className="list self-stretch">
              <tbody>
                {parts.map((p) => (
                  <tr key={p.id}>
                    <td>
                      <span className="flex items-center gap-2 font-semibold"><Swatch nature={p.nature} /> {p.label}</span>
                      <span className="block text-sm text-ink-2 mt-0.5 pl-5">
                        {p.items.length > 1 || p.id === 'venda' || p.id === 'tributos'
                          ? p.items.map((i) => `${i.label.replace(' (por dentro)', '').replace(' mensais', '').replace(' fixos', '').replace(' de vendas', '').replace(' da entrega', '')} ${pctShort(i.percentual)}`).join(', ')
                          : p.detail}
                      </span>
                    </td>
                    <td className="r num align-top whitespace-nowrap font-semibold">{money(p.value)}</td>
                    <td className="r num align-top text-ink-2 sm:w-[72px]">{pct(p.percent, 1)}</td>
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr><td>Preço sugerido</td><td className="r num whitespace-nowrap">{money(m.preco_venda_sugerido)}</td><td className="r num">100,0%</td></tr>
              </tfoot>
            </table>
          </div>
        ) : (
          <table className="list">
            <tbody>
              {m.encargos.filter((e) => e.percentual > 0).sort((a, b) => b.percentual - a.percentual).map((e) => <tr key={e.key}><td>{e.label}</td><td className="r num">{pct(e.percentual)}</td></tr>)}
            </tbody>
            <tfoot><tr><td>Soma dos encargos</td><td className="r num text-neg">{pct(m.total_percentual)}</td></tr></tfoot>
          </table>
        )}
      </div>
    </Panel>
  );
};

export default PriceHero;
