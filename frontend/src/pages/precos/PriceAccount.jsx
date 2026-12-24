// A conta completa do preço: a mesma da planilha MARKUP, com as células editáveis.
import React from 'react';
import { Panel, Section, SheetLegend } from '../../components/ui';
import { CalcCell, NumberCell, SelectCell, SheetFrame } from '../../components/ui/sheet';
import { Swatch } from '../../components/money';
import { cx } from '../../utils/cx';
import { brl, channelLabel, modelLabel, money, pct, REGIME_LABEL } from '../../utils/format';
import { FIELD_BY_ENCARGO, GROUPS } from './composition';

const Step = ({ label, value, hint, strong }) => (
  <div className="shrink-0">
    <p className="text-sm text-ink-2">{label}</p>
    <p className={cx('num font-heavy', strong ? 'text-2xl' : 'text-lg')}>{value}</p>
    {hint && <p className="text-xs text-ink-2">{hint}</p>}
  </div>
);
const Op = ({ children }) => <p className="shrink-0 self-center text-ink-2 num px-1">{children}</p>;

const PriceAccount = ({ result, channel, editor }) => {
  const m = result.markup;
  const { canal, parametros, produto } = result;
  const ok = m.status === 'OK';
  const { sim, setChannelField, setAllocation, setTier } = editor;
  const changed = (field) => sim.channel[field] !== undefined;
  const editable = (field, format = 'percent', label = field, min) => (
    <NumberCell value={Number(canal[field] || 0)} format={format} label={label} min={min} onCommit={(v) => setChannelField(field, v)} className={changed(field) ? 'font-semibold' : ''} />
  );
  const order = ['custo', 'tributos', 'venda', 'estrutura', 'lucro'].map((id) => GROUPS.find((g) => g.id === id)).filter((g) => g.id !== 'custo');

  return (
    <div className="space-y-8">
      {ok && (
        <Section title="A conta, do custo ao preço de tabela">
          <Panel className="flex items-start gap-4 sm:gap-5 overflow-x-auto scroll-thin">
            <Step label="Custo de compra" value={brl(m.preco_compra)} hint={REGIME_LABEL[result.regime]} />
            <Op>÷ (100% − {pct(m.total_percentual)})</Op>
            <Step label="Preço sugerido" value={brl(m.preco_venda_sugerido)} hint={`divisor ${m.divisor.toLocaleString('pt-BR', { minimumFractionDigits: 4, maximumFractionDigits: 4 })}`} strong />
            <Op>+ IPI {pct(m.ipi_percentual)}</Op>
            <Step label="Preço com IPI" value={brl(m.preco_venda_com_ipi)} hint={`IPI de ${brl(m.ipi_valor)}`} />
            <Op>÷ (100% − {pct(m.desconto_fora_percentual, 0)})</Op>
            <Step label="Preço de tabela" value={brl(m.valor_com_desconto_fora)} hint={`com ${brl(m.desconto_fora_valor)} de desconto, volta a ${brl(m.valor_venda_liquido)}`} />
          </Panel>
        </Section>
      )}

      <div className="grid gap-8 xl:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)]">
        <Section title="O que o preço precisa cobrir" description="Cada percentual é sobre o preço de venda." actions={<SheetLegend />}>
          <SheetFrame>
            <table className="sheet min-w-[560px]">
              <thead>
                <tr><th className="text-left">Encargo</th><th className="text-right w-[120px]">% do preço</th><th className="text-right w-[120px]">Por peça</th><th className="text-right w-[130px]">No mês</th></tr>
              </thead>
              <tbody>
                {order.map((g) => {
                  const items = g.keys.map((k) => m.encargos.find((e) => e.key === k)).filter(Boolean);
                  return (
                    <React.Fragment key={g.id}>
                      <tr className="group"><td colSpan={4}><span className="inline-flex items-center gap-2"><Swatch nature={g.nature} /> {g.label}</span></td></tr>
                      {items.map((e) => {
                        const field = FIELD_BY_ENCARGO[e.key];
                        return (
                          <tr key={e.key}>
                            <td className="cell">{e.label.replace(' antes do IR/CS', ' antes do IR e CSLL')}</td>
                            {field ? editable(field, 'percent', e.label, 0) : <CalcCell value={e.percentual} format="percent" title="Total mensal × parte do canal × rateio do modelo ÷ venda atribuída" />}
                            <CalcCell value={ok ? (m.preco_venda_sugerido * e.percentual) / 100 : null} />
                            <CalcCell value={e.valor} />
                          </tr>
                        );
                      })}
                    </React.Fragment>
                  );
                })}
                <tr className="total">
                  <td className="cell">Soma dos encargos</td>
                  <td className="cell text-right num">{pct(m.total_percentual)}</td>
                  <td className="cell text-right num">{ok ? money(m.preco_venda_sugerido - m.preco_compra) : '—'}</td>
                  <td className="cell text-right num">{money(m.encargos.reduce((a, e) => a + e.valor, 0))}</td>
                </tr>
              </tbody>
            </table>
          </SheetFrame>
        </Section>

        <div className="space-y-8 min-w-0">
          <Section title="De onde vem o rateio da estrutura">
            <SheetFrame>
              <table className="sheet">
                <tbody>
                  <tr><td className="cell">Meta de venda de {channelLabel(channel)}</td>{editable('sales_target', 'money', 'Meta de venda do canal', 0)}</tr>
                  <tr><td className="cell">Rateio do {modelLabel(produto)}</td><NumberCell value={parametros.rateio_total ? 100 : Number(produto.allocation_percent)} format="percent" disabled={parametros.rateio_total} label="Rateio do modelo" min={0} onCommit={setAllocation} /></tr>
                  <tr><td className="cell font-semibold">Venda atribuída ao modelo</td><CalcCell value={m.valor_venda_atribuido} strong /></tr>
                  <tr><td className="cell">Parte do custo fixo no canal</td>{editable('fixed_cost_share_percent', 'percent', 'Parte do custo fixo', 0)}</tr>
                  <tr><td className="cell">Parte da folha no canal</td>{editable('payroll_share_percent', 'percent', 'Parte da folha', 0)}</tr>
                  <tr><td className="cell">Parte do pró-labore no canal</td>{editable('prolabore_share_percent', 'percent', 'Parte do pró-labore', 0)}</tr>
                  <tr>
                    <td className="cell">Faixa do IPI</td>
                    <SelectCell value={m.ipi_faixa} label="Faixa do IPI" onChange={(v) => setTier(Number(v))}>
                      <option value={1}>Faixa 1, {pct(Number(canal.ipi_tier1_percent))}</option>
                      <option value={2}>Faixa 2, {pct(Number(canal.ipi_tier2_percent))}</option>
                    </SelectCell>
                  </tr>
                </tbody>
              </table>
            </SheetFrame>
          </Section>

          {ok && (
            <Section title="O que sobra">
              <SheetFrame>
                <table className="sheet">
                  <tbody>
                    <tr><td className="cell">Lucro antes do IR e CSLL, por peça</td><CalcCell value={m.lucro.antes_ir_cs} /></tr>
                    <tr><td className="cell">IR e CSLL ({pct(parametros.ir_percent + parametros.csll_percent, 0)} do lucro)</td><CalcCell value={m.lucro.ir_cs} /></tr>
                    <tr><td className="cell font-semibold">Lucro líquido por peça</td><CalcCell value={m.lucro.liquido_unitario} strong /></tr>
                    <tr><td className="cell">Peças por mês para bater a meta</td><CalcCell value={m.quantidade_mes} format="qty" /></tr>
                    <tr className="total"><td className="cell">Lucro líquido no mês</td><td className="cell text-right num">{money(m.lucro.liquido_total)}</td></tr>
                  </tbody>
                </table>
              </SheetFrame>
            </Section>
          )}
        </div>
      </div>
    </div>
  );
};

export default PriceAccount;
